/** Veille : essai unique, limites de l'offre, accès aux veilles, adresses du matin, appareils. */
const express = require('express');
const webpush = require('web-push');
const request = require('supertest');

const mockDb = {};
jest.mock('../../supabase-config', () => ({ supabase: require('../helpers/mini-supabase').createMiniSupabase(mockDb) }));
const mockPay = jest.fn();
jest.mock('../../services/ebilling-payment.service', () => ({ initiatePayment: (...a) => mockPay(...a), generateReference: () => 'REF' }));
jest.mock('../../middleware/rate-limiter', () => ({ veilleTrialLimiter: (req, res, next) => next() }));

const MOI = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const app = express();
app.use(express.json());
app.use('/veille', require('../../routes/veille-subscriptions'));
app.use('/alerts', require('../../routes/alerts'));
app.use('/push', require('../../routes/push'));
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
