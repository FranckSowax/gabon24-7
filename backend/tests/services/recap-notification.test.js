/**
 * Notification de la vidéo du jour : une fois par jour, seulement pour une
 * édition approuvée et mise en ligne le jour même. Base et envois simulés.
 */

const cron = require('node-cron');
const {
  markRecapReady, buildRecapNotification, notifyDailyRecap, RECAP_NOTIFICATION_CRON,
} = require('../../services/recap-notification');
const { toPayload } = require('../../services/push-notifications');

const CONFIG = { enabled: true, publicKey: 'pub', privateKey: 'priv', subject: 'https://gaboninsight.com' };
const EIGHT = new Date('2026-12-28T07:00:00Z'); // 8 h à Libreville
const VIDEO = { id: 'video-28', description: 'Sujet A · Sujet B · Sujet C · Sujet D', is_active: true, created_at: '2026-12-28T06:40:00Z' };

let db;

// Petite base en mémoire : seules les opérations utilisées sont reproduites.
const supabase = {
  from(table) {
    const filters = [];
    let op = null;
    const rows = () => db[table].filter((row) => filters.every((test) => test(row)));
    const q = {
      select: () => {
        if (!op) return q;
        const matched = rows();
        matched.forEach((row) => Object.assign(row, op));
        return Promise.resolve({ data: matched.map(({ key }) => ({ key })), error: null });
      },
      eq: (column, value) => { filters.push((row) => row[column] === value); return q; },
      neq: (column, value) => { filters.push((row) => row[column] !== value); return q; },
      order: () => q,
      range: () => Promise.resolve({ data: db[table], error: null }),
      maybeSingle: () => Promise.resolve({ data: rows()[0] || null, error: null }),
      update: (payload) => { op = payload; return q; },
      upsert: (row, { ignoreDuplicates } = {}) => {
        const existing = db[table].find((item) => item.key === row.key);
        if (!existing) db[table].push({ ...row });
        else if (!ignoreDuplicates) Object.assign(existing, row);
        return Promise.resolve({ error: null });
      },
    };
    return q;
  },
};

const send = jest.fn(async () => ({}));
const run = (now = EIGHT) => notifyDailyRecap({ supabase, config: CONFIG, send, now });

beforeEach(() => {
  send.mockClear();
  db = {
    push_state: [],
    hero_videos: [{ ...VIDEO }],
    push_subscriptions: [{ endpoint: 'https://web.push.apple.com/abc', p256dh: 'a', auth: 'b' }],
  };
});

describe('notification de la vidéo du jour', () => {
  it('part à 8 h pour une vidéo approuvée, une seule fois dans la journée', async () => {
    await markRecapReady({ supabase, videoId: VIDEO.id });
    expect(await run()).toMatchObject({ videoId: VIDEO.id, sent: 1, failed: 0 });
    expect(await run(new Date('2026-12-28T07:05:00Z'))).toEqual({ skipped: 'déjà annoncée' });

    // Vidéo corrigée et redéposée le même jour : pas de seconde sonnerie.
    db.hero_videos.push({ ...VIDEO, id: 'video-28-corrigee' });
    await markRecapReady({ supabase, videoId: 'video-28-corrigee' });
    expect(await run(new Date('2026-12-28T10:00:00Z'))).toEqual({ skipped: 'déjà annoncée' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('n\'annonce pas un récap déposé sans accord', async () => {
    expect(await run()).toEqual({ skipped: 'aucune vidéo approuvée' });
    expect(send).not.toHaveBeenCalled();
  });

  it('n\'annonce ni la vidéo de la veille ni une vidéo retirée, puis part dès que celle du jour arrive', async () => {
    db.hero_videos = [{ ...VIDEO, id: 'video-27', created_at: '2026-12-27T11:52:00Z' }];
    await markRecapReady({ supabase, videoId: 'video-27' });
    expect(await run()).toEqual({ skipped: 'pas de vidéo approuvée aujourd\'hui' });

    db.hero_videos.push({ ...VIDEO, created_at: '2026-12-28T09:28:00Z', is_active: false });
    await markRecapReady({ supabase, videoId: VIDEO.id });
    expect(await run(new Date('2026-12-28T09:30:00Z'))).toEqual({ skipped: 'pas de vidéo approuvée aujourd\'hui' });

    db.hero_videos[1].is_active = true;
    expect(await run(new Date('2026-12-28T09:35:00Z'))).toMatchObject({ videoId: VIDEO.id, sent: 1 });
  });

  it('repart le lendemain', async () => {
    await markRecapReady({ supabase, videoId: VIDEO.id });
    await run();
    db.hero_videos.push({ ...VIDEO, id: 'video-29', created_at: '2026-12-29T06:45:00Z' });
    await markRecapReady({ supabase, videoId: 'video-29' });
    expect(await run(new Date('2026-12-29T07:00:00Z'))).toMatchObject({ videoId: 'video-29', sent: 1 });
  });

  it('ouvre la page de la vidéo au clic, sur iPhone comme sur Android', () => {
    const notification = buildRecapNotification(VIDEO);
    expect(notification.body).toBe('Sujet A\nSujet B\n+ 2 autres sujets en vidéo');
    expect(JSON.parse(toPayload(notification))).toMatchObject({
      url: '/video-du-jour/?v=video-28',
      notification: { navigate: 'https://gaboninsight.com/video-du-jour/?v=video-28' },
    });
    expect(buildRecapNotification({ id: 'x', description: null }).body).toBe('L\'essentiel de l\'actualité en vidéo');
  });

  it('a un horaire valide', () => {
    expect(cron.validate(RECAP_NOTIFICATION_CRON)).toBe(true);
  });
});
