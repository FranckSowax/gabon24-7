/** L'identité utilisée est celle du jeton, jamais celle envoyée par le navigateur. */
const express = require('express');
const request = require('supertest');

const MOI = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const PROJET = '33333333-3333-4333-8333-333333333333';
const PROJET_AUTRE = '44444444-4444-4444-8444-444444444444';
const FORMATION = '55555555-5555-4555-8555-555555555555';
const FORMATION_AUTRE = '66666666-6666-4666-8666-666666666666';
const CAMPAGNE = '77777777-7777-4777-8777-777777777777';

const mockDb = {};
jest.mock('../../supabase-config', () => {
  const table = (name) => {
    const filters = []; let op = 'select'; let payload;
    const run = () => {
      const rows = (mockDb[name] = mockDb[name] || []);
      if (op === 'insert') { const items = [].concat(payload).map((r) => ({ id: 'new', ...r })); rows.push(...items); return { data: items, error: null }; }
      const hits = rows.filter((r) => filters.every(([k, v]) => String(r[k]) === String(v)));
      if (op === 'delete') mockDb[name] = rows.filter((r) => !hits.includes(r));
      if (op === 'update') hits.forEach((r) => Object.assign(r, payload));
      return { data: hits, error: null, count: hits.length };
    };
    const b = {};
    for (const m of ['select', 'order', 'limit', 'in', 'gte', 'lte', 'range']) b[m] = () => b;
    b.eq = (k, v) => { filters.push([k, v]); return b; };
    b.insert = (v) => { op = 'insert'; payload = v; return b; };
    b.update = (v) => { op = 'update'; payload = v; return b; };
    b.delete = () => { op = 'delete'; return b; };
    b.maybeSingle = async () => ({ data: run().data[0] || null, error: null });
    b.single = async () => { const d = run().data[0]; return d ? { data: d, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }; };
    b.then = (ok, ko) => Promise.resolve(run()).then(ok, ko);
    return b;
  };
  const supabase = {
    from: table,
    rpc: jest.fn(async () => ({ data: true, error: null })),
    auth: { getUser: async (t) => (/^t-/.test(t) ? { data: { user: { id: t.slice(2), email: 'moi@example.com' } }, error: null } : { data: { user: null }, error: { message: 'x' } }) },
  };
  return { supabase };
});
jest.mock('../../config/supabase', () => ({ supabase: require('../../supabase-config').supabase }));
jest.mock('../../services/gemini-service', () => ({}));
jest.mock('../../services/emailService', () => ({ sendFeedbackNotification: jest.fn(async () => ({})) }));
jest.mock('../../services/upload-service', () => ({}));

const { supabase } = require('../../supabase-config');
const { requireOwnUser } = require('../../middleware/auth');
const { requireProjectScope } = require('../../middleware/project-access');

const app = express();
app.use(express.json());
app.use(['/api/training', '/api/polls/vote', '/api/user-contexts', '/api/generate-letter'], requireOwnUser);
app.use(['/api/training', '/api/generate-letter'], requireProjectScope);
app.use('/api/training', require('../../routes/training'));
app.use('/api/polls', require('../../routes/polls'));
app.use('/api/user-contexts', require('../../routes/user-contexts'));
app.use('/api/generate-letter', require('../../routes/generate-letter'));
app.use('/api/feedback', require('../../routes/feedback'));
app.use('/api/campaigns', require('../../routes/campaigns'));
app.use('/api/projects', require('../../routes/projects'));
app.use('/api', require('../../routes/trending'));

const moi = (r) => r.set('Authorization', `Bearer t-${MOI}`);

beforeEach(() => {
  supabase.rpc.mockClear();
  for (const k of Object.keys(mockDb)) delete mockDb[k];
  Object.assign(mockDb, {
    users: [{ id: MOI, is_admin: false }, { id: AUTRE, is_admin: false }],
    saved_projects: [{ id: PROJET, user_id: MOI }, { id: PROJET_AUTRE, user_id: AUTRE }],
    ai_trainings: [
      { id: FORMATION, user_id: MOI, training_title: 'A' },
      { id: FORMATION_AUTRE, user_id: AUTRE, project_id: PROJET_AUTRE, training_title: 'B' },
    ],
    user_contexts: [{ id: 'c1', user_id: AUTRE }],
    project_actions: [{ id: 'a1', project_id: PROJET_AUTRE, user_id: AUTRE }],
    campaigns: [{ id: CAMPAGNE, user_id: AUTRE, status: 'pending', name: 'Pub', admin_notes: 'secret' }],
    campaign_analytics: [{ campaign_id: CAMPAGNE, event_type: 'view', ip_address: '1.2.3.4', created_at: '2026-12-01T00:00:00Z' }],
  });
});

test('formations : la mienne seulement', async () => {
  expect((await moi(request(app).get(`/api/training/${FORMATION}`))).status).toBe(200);
  expect((await moi(request(app).get(`/api/training/${FORMATION_AUTRE}`))).status).toBe(403);
  expect((await moi(request(app).get(`/api/training/project/${PROJET_AUTRE}`))).status).toBe(403);
  expect((await moi(request(app).get(`/api/training/project/${PROJET}`))).status).toBe(200);
  mockDb.project_collaborators = [{ id: 'k', project_id: PROJET_AUTRE, collaborator_id: MOI, status: 'accepted' }];
  expect((await moi(request(app).get(`/api/training/${FORMATION_AUTRE}`))).status).toBe(200);
});

test('vote : connexion exigée, jamais au nom d\'un autre', async () => {
  const vote = { questionId: 'q', pollId: 'p', response: 'yes' };
  expect((await request(app).post('/api/polls/vote').send({ ...vote, userId: AUTRE })).status).toBe(401);
  expect((await moi(request(app).post('/api/polls/vote')).send({ ...vote, userId: AUTRE })).status).toBe(403);
  expect((await moi(request(app).post('/api/polls/vote')).send(vote)).body.success).toBe(true);
  expect(mockDb.poll_votes.map((v) => v.user_id)).toEqual([MOI]);
});

test('contextes et courriers d\'un autre : refusés', async () => {
  expect((await moi(request(app).get(`/api/user-contexts?userId=${AUTRE}`))).status).toBe(403);
  expect((await moi(request(app).delete(`/api/user-contexts/c1?userId=${AUTRE}`))).status).toBe(403);
  expect(mockDb.user_contexts).toHaveLength(1);
  expect((await moi(request(app).get(`/api/generate-letter/${PROJET_AUTRE}?userId=${AUTRE}`))).status).toBe(403);
  expect((await moi(request(app).post('/api/generate-letter')).send({ userId: MOI, projectId: PROJET_AUTRE })).status).toBe(403);
});

test('avis et vues : attribués au compte du jeton, ou anonymes', async () => {
  await request(app).post('/api/feedback').send({ userId: AUTRE, type: 'bug', message: 'x' });
  await moi(request(app).post('/api/feedback')).send({ userId: AUTRE, type: 'bug', message: 'x' });
  expect(mockDb.feedbacks.map((f) => f.user_id)).toEqual([null, MOI]);
  await request(app).post('/api/articles/x/view').set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120').send({ userId: AUTRE });
  expect(supabase.rpc).toHaveBeenCalledWith('record_article_view', expect.objectContaining({ p_user_id: null }));
});

test('campagne : ni fiche en attente, ni adresses IP, ni notes internes pour un tiers', async () => {
  expect((await request(app).get(`/api/campaigns/${CAMPAGNE}`)).status).toBe(404);
  expect((await request(app).get(`/api/campaigns/${CAMPAGNE}/analytics`)).status).toBe(401);
  expect((await moi(request(app).get(`/api/campaigns/${CAMPAGNE}/analytics`))).status).toBe(403);
  mockDb.campaigns[0].status = 'active';
  const pub = await request(app).get(`/api/campaigns/${CAMPAGNE}`);
  expect(pub.body.campaign.name).toBe('Pub');
  expect(pub.body.campaign).not.toHaveProperty('admin_notes');
  const active = await request(app).get('/api/campaigns/active');
  expect(active.body.campaign).not.toHaveProperty('user_id');
  mockDb.campaigns[0].user_id = MOI;
  expect((await moi(request(app).get(`/api/campaigns/${CAMPAGNE}/analytics`))).status).toBe(200);
});

test('réinitialiser le projet d\'un autre ne supprime rien', async () => {
  expect((await moi(request(app).post(`/api/projects/${PROJET_AUTRE}/reset`))).status).toBe(403);
  expect(mockDb.project_actions).toHaveLength(1);
});
