/** Veille : essai unique, limites de l'offre, accès aux veilles, adresses du matin, appareils. */
const express = require('express');
const webpush = require('web-push');
const request = require('supertest');

const mockDb = {};
jest.mock('../../supabase-config', () => ({ supabase: require('../helpers/mini-supabase').createMiniSupabase(mockDb) }));
const mockPay = jest.fn();
jest.mock('../../services/ebilling-payment.service', () => ({ initiatePayment: (...a) => mockPay(...a), generateReference: () => 'REF' }));
const mockMail = jest.fn();
jest.mock('../../services/mailer', () => ({ ...jest.requireActual('../../services/mailer'), send: (...a) => mockMail(...a) }));
jest.mock('../../middleware/rate-limiter', () => ({ veilleTrialLimiter: (req, res, next) => next() }));

const MOI = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const app = express();
app.use(express.json());
app.use('/veille', require('../../routes/veille-subscriptions'));
app.use('/alerts', require('../../routes/alerts'));
app.use('/push', require('../../routes/push'));
app.use('/agent', require('../../routes/agent-veille'));
const as = (r, id = MOI) => r.set('Authorization', `Bearer t-${id}`);
const alert = { keywords: ['Comilog'], categories: ['mines'], scope: 'precis', zone: 'haut-ogooue' };

beforeEach(() => {
  Object.keys(mockDb).forEach((k) => delete mockDb[k]);
  mockPay.mockReset().mockResolvedValue({ success: true, reference: 'REF' });
  const plan = { id: 'p', slug: 'particulier', name: 'Particulier', is_active: true, price_monthly: 2000, max_alerts: 2, max_keywords_per_alert: 3, max_recap_emails: 1 };
  mockDb.users = [{ id: MOI, is_admin: false }, { id: AUTRE, is_admin: false }];
  mockDb.veille_plans = [plan];
});
const subscribe = (id = MOI) => { mockDb.veille_subscriptions = [{ id: 's', user_id: id, status: 'active', current_period_end: '2099-01-01T00:00:00Z', veille_plans: mockDb.veille_plans[0] }]; };

it('démarre un essai de 24 h, une seule fois, sans WhatsApp', async () => {
  const first = await as(request(app).post('/veille/trial')).send({ alert });
  expect(first.status).toBe(201);
  expect(mockDb.user_alerts).toMatchObject([{ user_id: MOI, name: 'Mines, Comilog', scope: 'precis', zone: 'haut-ogooue', is_active: true }]);
  expect(mockDb.veille_recap_recipients).toMatchObject([{ user_id: MOI, email: '11@exemple.ga' }]);
  expect(mockDb.veille_subscriptions).toMatchObject([{ status: 'trial', plan_id: 'p' }]);
  expect(JSON.stringify(mockDb)).not.toMatch(/whatsapp/);
  expect((await as(request(app).post('/veille/trial')).send({ alert })).status).toBe(409);
  expect((await request(app).post('/veille/trial').send({ alert })).status).toBe(401);
});
it('refuse une veille vide ou une activité inconnue', async () => {
  expect((await as(request(app).post('/veille/trial')).send({ alert: { keywords: [], categories: [] } })).body.error).toMatch(/au moins/);
  expect((await as(request(app).post('/veille/trial')).send({ alert: { keywords: [], categories: ['inconnue'] } })).status).toBe(400);
});
it('transmet la veille choisie au paiement', async () => {
  await as(request(app).post('/veille/subscribe')).send({ planSlug: 'particulier', alert });
  expect(mockPay.mock.calls[0][0]).toMatchObject({ amount: 2000, veilleAlert: { keywords: ['Comilog'], categories: ['mines'] } });
  expect((await as(request(app).post('/veille/subscribe')).send({ planSlug: 'gratuit', alert })).status).toBe(400);
  const tooMany = await as(request(app).post('/veille/subscribe')).send({ planSlug: 'particulier', alert: { ...alert, keywords: ['aa', 'bb', 'cc', 'dd'] } });
  expect(tooMany.status).toBe(400);
});
it('applique les limites et réserve chaque veille à son propriétaire', async () => {
  expect((await as(request(app).post('/alerts/create')).send(alert)).body.requiresSubscription).toBe(true);
  subscribe();
  const { body } = await as(request(app).post('/alerts/create')).send({ ...alert, user_id: AUTRE });
  expect(body.alert.user_id).toBe(MOI);
  await as(request(app).post('/alerts/create')).send(alert);
  expect((await as(request(app).post('/alerts/create')).send(alert)).status).toBe(403);
  expect((await as(request(app).put(`/alerts/${body.alert.id}`)).send({ ...alert, name: 'Renommée' })).body.alert.name).toBe('Renommée');
  expect((await as(request(app).patch(`/alerts/${body.alert.id}`)).send({ is_active: false })).body.alert.is_active).toBe(false);
  expect((await as(request(app).put(`/alerts/${body.alert.id}`), AUTRE).send(alert)).status).toBe(404);
});
it('limite les adresses du matin et respecte une désinscription', async () => {
  subscribe();
  expect((await as(request(app).post('/veille/recipients')).send({ email: 'Moi@Exemple.ga' })).status).toBe(201);
  expect((await as(request(app).post('/veille/recipients')).send({ email: 'deux@exemple.ga' })).status).toBe(403);
  const [{ id }] = mockDb.veille_recap_recipients;
  expect((await as(request(app).delete(`/veille/recipients/${id}`), AUTRE)).status).toBe(200);
  expect(mockDb.veille_recap_recipients).toHaveLength(1);
  expect((await request(app).post('/veille/recap/unsubscribe').send({ id })).status).toBe(200);
  expect((await as(request(app).post('/veille/recipients')).send({ email: 'moi@exemple.ga' })).status).toBe(409);
  expect((await request(app).post('/veille/recap/unsubscribe').send({ id: MOI })).status).toBe(404);
});
it('rattache l’appareil au compte connecté, et le détache sans compte', async () => {
  const keys = webpush.generateVAPIDKeys();
  Object.assign(process.env, { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey });
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } };
  await as(request(app).post('/push/subscribe')).send({ subscription });
  expect(mockDb.push_subscriptions).toMatchObject([{ user_id: MOI }]);
  await request(app).post('/push/subscribe').set('Authorization', 'Bearer expiré').send({ subscription });
  expect(mockDb.push_subscriptions).toMatchObject([{ user_id: MOI }]);
  await request(app).post('/push/subscribe').send({ subscription });
  expect(mockDb.push_subscriptions).toMatchObject([{ user_id: null }]);
});

it('redonne l’essai à qui n’a eu que l’ancienne démo WhatsApp', async () => {
  mockDb.veille_demo_trials = [{ id: 'x', user_id: MOI, email: '11@exemple.ga', whatsapp_number: '+241' }];
  mockDb.veille_subscriptions = [{ id: 'y', user_id: MOI, status: 'expired', payment_method: 'trial' }];
  expect((await as(request(app).get('/veille/subscription'))).body.trialAvailable).toBe(true);
  expect((await as(request(app).post('/veille/trial')).send({ alert: { other_activity: 'Boulangerie et pâtisserie' } })).status).toBe(201);
  expect(mockDb.user_alerts[0]).toMatchObject({ name: 'Boulangerie et pâtisserie', other_activity: 'Boulangerie et pâtisserie' });
  expect((await as(request(app).get('/veille/subscription'))).body.trialAvailable).toBe(false);
});

describe('agent de veille', () => {
  const KEY = 'v'.repeat(40);
  const agent = (r) => r.set('X-Agent-Key', KEY);
  const VEILLE = '33333333-3333-4333-8333-333333333333';
  const ARTICLE = '44444444-4444-4444-8444-444444444444';
  beforeEach(() => {
    process.env.VEILLE_AGENT_KEY = KEY;
    subscribe();
    mockDb.user_alerts = [{ id: VEILLE, user_id: MOI, name: 'Boulangerie', is_active: true, keywords: [], categories: [], other_activity: 'Boulangerie', scope: 'large', zone: null, agent_terms: [], agent_exclusions: [], agent_reviewed_at: null }];
    mockDb.articles = [{ id: ARTICLE, title: 'Le prix de la farine augmente', is_published: true, created_at: new Date().toISOString() }];
  });
  it('refuse une autre clé et ne révèle pas le client', async () => {
    expect((await request(app).get('/agent/veilles').set('X-Agent-Key', 'r'.repeat(40))).status).toBe(401);
    // La clé du récap, ajoutée par l'environnement, ne gêne pas X-Veille-Key et ne la remplace pas.
    const both = (veille) => request(app).get('/agent/veilles').set('X-Agent-Key', 'r'.repeat(40)).set('X-Veille-Key', veille);
    expect((await both(KEY)).status).toBe(200);
    expect((await agent(request(app).get('/agent/veilles')).set('X-Veille-Key', 'r'.repeat(40))).status).toBe(401);
    const { body } = await agent(request(app).get('/agent/veilles?a_traiter=1'));
    expect(body.veilles).toMatchObject([{ id: VEILLE, activite_libre: 'Boulangerie' }]);
    expect(JSON.stringify(body)).not.toContain(MOI);
    delete process.env.VEILLE_AGENT_KEY;
    expect((await agent(request(app).get('/agent/veilles'))).status).toBe(503);
  });
  it('mesure des critères, puis les enregistre ; le client qui change son choix les remet à zéro', async () => {
    const trial = await agent(request(app).put(`/agent/veilles/${VEILLE}/criteres`)).send({ termes: ['farine'], essai: true });
    expect(trial.body).toMatchObject({ enregistre: false, articles_7_jours: 1 });
    expect(mockDb.user_alerts[0].agent_terms).toEqual([]);
    await agent(request(app).put(`/agent/veilles/${VEILLE}/criteres`)).send({ termes: ['farine'], exclusions: ['recette'] });
    expect(mockDb.user_alerts[0]).toMatchObject({ agent_terms: ['farine'], agent_exclusions: ['recette'], agent_reviewed_at: expect.any(String) });
    await as(request(app).put(`/alerts/${VEILLE}`)).send({ other_activity: 'Pharmacie' });
    expect(mockDb.user_alerts[0]).toMatchObject({ agent_terms: [], agent_reviewed_at: null });
  });
  it('écarte un article hors sujet, qui n’est plus ni montré ni annoncé de nouveau', async () => {
    mockDb.alert_matches = [{ id: 'm', alert_id: VEILLE, user_id: MOI, article_id: ARTICLE, matching_type: 'keyword', matched_keywords: ['Boulangerie'], created_at: new Date().toISOString(), articles: { title: 'Le prix de la farine augmente' }, user_alerts: { name: 'Boulangerie' } }];
    const liste = async () => (await as(request(app).get('/alerts/recent-matches'))).body.matches.length;
    expect(await liste()).toBe(1);
    const ecarter = () => agent(request(app).post(`/agent/veilles/${VEILLE}/ecarter`)).send({ articles: [ARTICLE] });
    expect((await ecarter()).body).toMatchObject({ ecartes: 1 });
    expect((await ecarter()).body).toMatchObject({ ecartes: 0 });
    expect(await liste()).toBe(0);
    expect((await agent(request(app).get('/agent/veilles'))).body.veilles[0].derniers_articles).toEqual([]);
    expect((await agent(request(app).post(`/agent/veilles/${VEILLE}/articles`)).send({ articles: [ARTICLE] })).body).toMatchObject({ retenus: 0 });
  });
  it('annonce un article une seule fois, avec un texte fixé par le serveur', async () => {
    const send = () => agent(request(app).post(`/agent/veilles/${VEILLE}/articles`)).send({ articles: [ARTICLE], message: 'texte de l’agent' });
    expect((await send()).body).toMatchObject({ retenus: 1 });
    expect((await send()).body).toMatchObject({ retenus: 0, ignores: 1 });
    expect(mockDb.notifications).toMatchObject([{ title: 'Alerte Gabon Insight', message: 'Le prix de la farine augmente' }]);
    mockDb.veille_subscriptions = [];
    expect((await send()).status).toBe(404);
  });
});

describe('veille comprise dans l’abonnement Professionnel', () => {
  const { activeSubscriberIds } = require('../../services/veille-alerts');
  const professionnel = (row = {}) => {
    mockDb.subscription_plans = [{ id: 'pro', slug: 'pro' }, { id: 'prem', slug: 'discovery' }];
    mockDb.subscriptions = [{ id: 'a', user_id: MOI, plan_id: 'pro', status: 'active', current_period_end: '2099-01-01T00:00:00Z', ...row }];
  };
  const etat = async () => (await as(request(app).get('/veille/subscription'))).body;
  it('ouvre l’offre Essentiel sans paiement et inscrit au récapitulatif', async () => {
    professionnel();
    expect(await etat()).toMatchObject({ subscribed: true, subscription: { status: 'included', veille_plans: { slug: 'particulier' } } });
    expect(await activeSubscriberIds()).toEqual([MOI]);
    expect((await as(request(app).post('/alerts/create')).send(alert)).status).toBe(201);
    expect(mockDb.veille_recap_recipients).toMatchObject([{ user_id: MOI, email: '11@exemple.ga' }]);
    await as(request(app).post('/alerts/create')).send(alert);
    expect((await as(request(app).post('/alerts/create')).send(alert)).status).toBe(403);
  });
  it.each([[{ current_period_end: '2020-01-01T00:00:00Z' }], [{ status: 'cancelled' }], [{ plan_id: 'prem' }], [{ user_id: AUTRE }]])('ne l’ouvre pas pour %j', async (row) => {
    professionnel(row);
    expect((await etat()).subscribed).toBe(false);
  });
  it('garde l’offre veille payée si le client en a une', async () => {
    professionnel(); subscribe();
    expect((await etat()).subscription.status).toBe('active');
  });
});
it('envoie l’e-mail d’essai à l’adresse du compte seulement', async () => {
  mockMail.mockResolvedValueOnce({ id: '1' }).mockRejectedValueOnce(new Error('Resend 403'));
  expect((await as(request(app).post('/veille/test-email')).send({ email: 'autre@exemple.ga' })).status).toBe(200);
  expect(mockMail.mock.calls[0][0].to).toBe('11@exemple.ga');
  expect((await as(request(app).post('/veille/test-email'))).status).toBe(502);
  expect((await request(app).post('/veille/test-email')).status).toBe(401);
});

it('donne l’image de chaque article retenu', async () => {
  mockDb.user_alerts = [{ id: 'v', user_id: MOI }];
  const retenu = (id, articles) => ({ id, alert_id: 'v', article_id: id, user_alerts: { name: 'Mines' }, articles });
  mockDb.alert_matches = [retenu('1', { image_url: 'https://a.ga/1.jpg' }), retenu('2', { image_url: null, image_urls: ['https://a.ga/2.jpg'] }), retenu('3', {})];
  const { body } = await as(request(app).get('/alerts/recent-matches'));
  expect(body.matches.map((match) => match.article_image)).toEqual(['https://a.ga/1.jpg', 'https://a.ga/2.jpg', null]);
});
