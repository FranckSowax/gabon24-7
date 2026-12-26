/**
 * Notifications push : abonnements, regroupement des articles, envoi sans
 * doublon et nettoyage des abonnements expirés. Base et envois simulés ; un
 * test passe par la vraie bibliothèque web-push pour vérifier le chiffrement.
 */

const crypto = require('crypto');
const express = require('express');
const request = require('supertest');
const webpush = require('web-push');

const mockDb = { subscriptions: [], state: null, articles: [], claimLost: false, queries: [] };

jest.mock('../../supabase-config', () => {
  const from = (table) => {
    const q = { table, filters: [], op: 'select' };
    const done = (result) => Promise.resolve(result);
    q.select = () => q;
    q.order = () => q;
    q.eq = (column, value) => { q.filters.push(['eq', column, value]); return q.op === 'delete' ? q.finish() : q; };
    q.gt = (column, value) => { q.filters.push(['gt', column, value]); return q; };
    q.not = (column, operator, value) => { q.filters.push(['not', column, operator, value]); return q; };
    q.in = (column, values) => {
      mockDb.queries.push({ table, op: q.op, in: values });
      if (table === 'push_subscriptions' && q.op === 'delete') {
        mockDb.subscriptions = mockDb.subscriptions.filter((row) => !values.includes(row.endpoint));
      }
      return done({ error: null });
    };
    q.finish = () => {
      if (table === 'push_subscriptions' && q.op === 'delete') {
        const endpoint = q.filters.find((f) => f[1] === 'endpoint')[2];
        mockDb.subscriptions = mockDb.subscriptions.filter((row) => row.endpoint !== endpoint);
      }
      return done({ error: null });
    };
    q.maybeSingle = () => done({ data: mockDb.state ? { value: mockDb.state } : null, error: null });
    q.insert = (row) => { if (table === 'push_state') mockDb.state = row.value; return done({ error: null }); };
    q.upsert = (row) => {
      mockDb.subscriptions = mockDb.subscriptions.filter((existing) => existing.endpoint !== row.endpoint).concat(row);
      return done({ error: null });
    };
    q.update = (payload) => { q.op = 'update'; q.payload = payload; return q; };
    q.delete = () => { q.op = 'delete'; return q; };
    q.limit = () => {
      mockDb.queries.push({ table, filters: q.filters });
      const cursor = q.filters.find((f) => f[0] === 'gt')[2];
      const skipFacebook = q.filters.some((f) => f[0] === 'not');
      return done({
        data: mockDb.articles.filter((a) => a.created_at > cursor && !(skipFacebook && a.url.includes('facebook.com'))),
        error: null,
      });
    };
    q.range = (fromIndex, toIndex) => done({ data: mockDb.subscriptions.slice(fromIndex, toIndex + 1), error: null });
    // update(...).eq('key').eq('value').select('key') : réservation du curseur
    const select = q.select;
    q.select = (columns) => {
      if (q.op !== 'update') return select(columns);
      if (mockDb.claimLost) return done({ data: [], error: null });
      mockDb.state = q.payload.value;
      return done({ data: [{ key: 'articles_cursor' }], error: null });
    };
    return q;
  };
  return { supabase: { from } };
});

const { supabase } = require('../../supabase-config');
const {
  getPushConfig, isAllowedEndpoint, buildNotifications, toPayload, sendToAll, notifyNewArticles, MAX_INDIVIDUAL,
} = require('../../services/push-notifications');

const KEYS = webpush.generateVAPIDKeys();
const CONFIG = { enabled: true, publicKey: KEYS.publicKey, privateKey: KEYS.privateKey, subject: 'https://gaboninsight.com', includeFacebook: false };
const NOW = new Date('2026-12-11T10:00:00Z');

function browserSubscription(host = 'fcm.googleapis.com', id = 'abc') {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `https://${host}/fcm/send/${id}`,
    p256dh: ecdh.getPublicKey('base64url'),
    auth: crypto.randomBytes(16).toString('base64url'),
  };
}

const article = (n, overrides = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `Titre de l'article numéro ${n}`,
  source: 'AGP Gabon',
  media_name: 'AGP Gabon',
  category: 'Économie',
  image_url: `https://exemple.test/${n}.jpg`,
  image_urls: [],
  url: `https://agpgabon.ga/${n}`,
  created_at: `2026-12-11T09:5${n}:00.000000+00:00`,
  ...overrides,
});

beforeEach(() => {
  Object.assign(mockDb, { subscriptions: [], state: null, articles: [], claimLost: false, queries: [] });
});

describe('configuration', () => {
  it('reste désactivée tant que les deux clés ne sont pas posées', () => {
    expect(getPushConfig({}).enabled).toBe(false);
    expect(getPushConfig({ VAPID_PUBLIC_KEY: 'a' }).enabled).toBe(false);
    expect(getPushConfig({ VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b' })).toMatchObject({ enabled: true, subject: 'https://gaboninsight.com', includeFacebook: false });
  });
});

describe('adresses d\'abonnement', () => {
  it('accepte les services de notification des navigateurs', () => {
    [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ].forEach((endpoint) => expect(isAllowedEndpoint(endpoint)).toBe(true));
  });

  it('refuse tout le reste (le serveur n\'appelle jamais une adresse arbitraire)', () => {
    [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://evil.example/fcm.googleapis.com',
      'https://fcm.googleapis.com.evil.example/x',
      'https://169.254.169.254/latest/meta-data/',
      'https://localhost:3001/api',
      'pas une adresse',
      '',
    ].forEach((endpoint) => expect(isAllowedEndpoint(endpoint)).toBe(false));
  });
});

describe('contenu des notifications', () => {
  it('une notification par article jusqu\'au seuil, avec lien vers l\'article', () => {
    const notifications = buildNotifications([article(1), article(2, { category: 'Actualités', image_url: 'http://non-securise.test/x.jpg' })]);
    expect(notifications).toHaveLength(2);
    expect(notifications[0]).toEqual({
      title: 'AGP Gabon · Économie',
      body: 'Titre de l\'article numéro 1',
      url: '/article/00000000-0000-4000-8000-000000000001/',
      image: 'https://exemple.test/1.jpg',
      tag: 'article-00000000-0000-4000-8000-000000000001',
    });
    // Rubrique générique masquée, image http demandée en https.
    expect(notifications[1]).toMatchObject({ title: 'AGP Gabon', image: 'https://non-securise.test/x.jpg' });
    expect(buildNotifications([article(1, { image_url: null, image_urls: null })])[0].image).toBeNull();
  });

  it('regroupe en une seule notification au-delà du seuil', () => {
    const many = [1, 2, 3, 4, 5].map((n) => article(n));
    expect(many.length).toBeGreaterThan(MAX_INDIVIDUAL);
    const notifications = buildNotifications(many);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      title: '5 nouvelles actualités',
      body: 'Titre de l\'article numéro 5\n+ 4 autres dans l\'application',
      url: '/article/00000000-0000-4000-8000-000000000005/',
      image: 'https://exemple.test/5.jpg',
      tag: 'articles-groupe',
    });
  });

  it('complète un titre coupé par le flux, avec le texte du résumé seulement', () => {
    const body = (title, summary) => buildNotifications([article(1, { title, summary })])[0].body;
    expect(body('🇬🇦 La paroisse a célébré la naissanc...', '🇬🇦 La paroisse a célébré la naissance du Christ. Une messe a suivi.'))
      .toBe('🇬🇦 La paroisse a célébré la naissance du Christ');
    expect(body('UN CAP POUR L’ÉNERGIE ! Le Gabon franchit une no...', "UN CAP POUR L'ÉNERGIE !\n Le Gabon franchit une nouvelle étape avec M. Ndong à Kinguélé.\n Ce mercredi"))
      .toBe("UN CAP POUR L'ÉNERGIE ! Le Gabon franchit une nouvelle étape avec M. Ndong à Kinguélé");
    expect(body('Une affaire à suivre...', 'Un tout autre texte.')).toBe('Une affaire à suivre...');
    expect(body('Une affaire à suivre...', null)).toBe('Une affaire à suivre...');
  });

  it('ne compte qu\'une fois les titres en double et garde les titres longs entiers', () => {
    const notifications = buildNotifications([article(1), article(2, { title: 'TITRE DE L\'ARTICLE NUMÉRO 1' }), article(3, { title: 'x'.repeat(256) })]);
    expect(notifications).toHaveLength(2);
    expect(notifications[1].body).toBe('x'.repeat(256));
    expect(buildNotifications([])).toEqual([]);
  });

  it('donne à l\'iPhone une adresse complète à ouvrir, dans la limite de taille des envois', () => {
    const payload = toPayload(buildNotifications([article(1, { title: 'é€'.repeat(150), image_url: `https://exemple.test/${'a'.repeat(500)}.jpg` })])[0]);
    expect(JSON.parse(payload)).toMatchObject({
      web_push: 8030,
      url: '/article/00000000-0000-4000-8000-000000000001/',
      notification: { title: 'AGP Gabon · Économie', navigate: 'https://gaboninsight.com/article/00000000-0000-4000-8000-000000000001/' },
    });
    // Un message chiffré ne peut pas dépasser 4 096 octets.
    expect(Buffer.byteLength(payload)).toBeLessThan(3900);
  });
});

describe('envoi aux abonnés', () => {
  it('produit un message que la vraie bibliothèque sait chiffrer et signer', () => {
    const sub = browserSubscription();
    const [notification] = buildNotifications([article(1)]);
    const details = webpush.generateRequestDetails(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(notification),
      { TTL: 14400, urgency: 'normal', vapidDetails: { subject: CONFIG.subject, publicKey: CONFIG.publicKey, privateKey: CONFIG.privateKey } },
    );
    expect(details.endpoint).toBe(sub.endpoint);
    expect(details.headers.Authorization).toMatch(/^vapid t=/);
    expect(details.headers['Content-Encoding']).toBe('aes128gcm');
    expect(details.body.length).toBeGreaterThan(50);
  });

  it('envoie chaque notification à chaque abonné et supprime les abonnements expirés', async () => {
    mockDb.subscriptions = [browserSubscription('fcm.googleapis.com', 'ok'), browserSubscription('web.push.apple.com', 'expire'), browserSubscription('fcm.googleapis.com', 'panne')];
    const send = jest.fn(async (target) => {
      if (target.endpoint.endsWith('expire')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
      if (target.endpoint.endsWith('panne')) throw Object.assign(new Error('boom'), { statusCode: 500 });
      return { statusCode: 201 };
    });
    const stats = await sendToAll({ supabase, notifications: buildNotifications([article(1), article(2)]), config: CONFIG, send });

    expect(stats).toEqual({ subscribers: 3, sent: 2, failed: 2, removed: 1 });
    expect(mockDb.subscriptions.map((row) => row.endpoint.split('/').pop())).toEqual(['ok', 'panne']);
    const [target, payload, options] = send.mock.calls[0];
    expect(target.keys).toEqual({ p256dh: expect.any(String), auth: expect.any(String) });
    expect(JSON.parse(payload)).toHaveProperty('title');
    expect(options).toMatchObject({ TTL: 14400, vapidDetails: { subject: 'https://gaboninsight.com' } });
  });

  it('n\'appelle jamais une adresse enregistrée hors des services connus', async () => {
    mockDb.subscriptions = [{ endpoint: 'https://evil.example/x', p256dh: 'a', auth: 'b' }];
    const send = jest.fn();
    await sendToAll({ supabase, notifications: buildNotifications([article(1)]), config: CONFIG, send });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('annonce des nouveaux articles', () => {
  const run = (overrides = {}) => notifyNewArticles({ supabase, config: CONFIG, send: jest.fn(async () => ({})), now: NOW, ...overrides });

  it('ne fait rien sans clés', async () => {
    expect(await notifyNewArticles({ supabase, config: { enabled: false }, now: NOW })).toEqual({ skipped: 'non configuré' });
  });

  it('au premier passage, mémorise l\'instant sans rien envoyer', async () => {
    mockDb.articles = [article(1)];
    const send = jest.fn();
    expect(await run({ send })).toEqual({ initialized: true, articles: 0 });
    expect(mockDb.state).toBe(NOW.toISOString());
    expect(send).not.toHaveBeenCalled();
  });

  it('envoie les articles parus depuis le dernier passage et avance le curseur', async () => {
    mockDb.state = '2026-12-11T09:50:00.000000+00:00';
    mockDb.articles = [article(1), article(2)];
    mockDb.subscriptions = [browserSubscription()];
    const send = jest.fn(async () => ({}));
    const result = await run({ send });
    expect(result).toMatchObject({ articles: 2, notifications: 2, sent: 2, failed: 0 });
    expect(mockDb.state).toBe(article(2).created_at);

    // Passage suivant : plus rien de nouveau, aucun envoi.
    expect(await run({ send })).toEqual({ articles: 0 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('n\'envoie pas si un autre passage a déjà pris ces articles', async () => {
    mockDb.state = '2026-12-11T09:50:00.000000+00:00';
    mockDb.articles = [article(1)];
    mockDb.subscriptions = [browserSubscription()];
    mockDb.claimLost = true;
    const send = jest.fn();
    expect(await run({ send })).toEqual({ skipped: 'déjà traité par un autre passage' });
    expect(send).not.toHaveBeenCalled();
  });

  it('écarte les publications Facebook, sauf réglage contraire', async () => {
    mockDb.state = '2026-12-11T09:50:00.000000+00:00';
    mockDb.articles = [article(1, { url: 'https://www.facebook.com/page/posts/1' })];
    expect(await run()).toEqual({ articles: 0 });
    mockDb.state = '2026-12-11T09:50:00.000000+00:00';
    expect(await run({ config: { ...CONFIG, includeFacebook: true } })).toMatchObject({ articles: 1 });
  });
});

describe('routes /api/push', () => {
  let app;
  const sub = browserSubscription();
  const body = { subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } } };

  beforeEach(() => {
    process.env.VAPID_PUBLIC_KEY = KEYS.publicKey;
    process.env.VAPID_PRIVATE_KEY = KEYS.privateKey;
    jest.spyOn(console, 'error').mockImplementation(() => {});
    let routes;
    jest.isolateModules(() => { routes = require('../../routes/push'); });
    app = express();
    app.use(express.json());
    app.use('/api/push', routes);
  });
  afterEach(() => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    jest.restoreAllMocks();
  });

  it('donne la clé publique, jamais la clé privée', async () => {
    const res = await request(app).get('/api/push/config');
    expect(res.body).toEqual({ success: true, enabled: true, publicKey: KEYS.publicKey });
    expect(JSON.stringify(res.body)).not.toContain(KEYS.privateKey);
  });

  it('annonce le service désactivé sans clés', async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    expect((await request(app).get('/api/push/config')).body).toEqual({ success: true, enabled: false, publicKey: null });
    expect((await request(app).post('/api/push/subscribe').send(body)).status).toBe(503);
  });

  it('enregistre un abonnement, sans doublon, puis le supprime', async () => {
    expect((await request(app).post('/api/push/subscribe').send(body)).status).toBe(201);
    expect((await request(app).post('/api/push/subscribe').send(body)).status).toBe(201);
    expect(mockDb.subscriptions).toHaveLength(1);
    expect(mockDb.subscriptions[0]).toMatchObject({ endpoint: sub.endpoint, p256dh: sub.p256dh });

    expect((await request(app).post('/api/push/unsubscribe').send({ endpoint: sub.endpoint })).status).toBe(200);
    expect(mockDb.subscriptions).toHaveLength(0);
  });

  it('refuse un abonnement vers une adresse inconnue ou mal formé', async () => {
    const evil = { subscription: { ...body.subscription, endpoint: 'https://evil.example/hook' } };
    expect((await request(app).post('/api/push/subscribe').send(evil)).status).toBe(400);
    expect((await request(app).post('/api/push/subscribe').send({ subscription: { endpoint: sub.endpoint } })).status).toBe(400);
    expect((await request(app).post('/api/push/subscribe').send({})).status).toBe(400);
    expect((await request(app).post('/api/push/unsubscribe').send({ endpoint: 'https://evil.example/x' })).status).toBe(400);
    expect(mockDb.subscriptions).toHaveLength(0);
  });
});
