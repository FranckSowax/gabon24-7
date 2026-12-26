/** Gabon Insight Project : accord du porteur, présentation aux financeurs, lien privé. */
const express = require('express');
const request = require('supertest');

const PORTEUR = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const PROJET = '44444444-4444-4444-8444-444444444444';
const BANQUE = '55555555-5555-4555-8555-555555555555';
const PAUSE = '66666666-6666-4666-8666-666666666666';

// Petite base en mémoire : filtres et jointures utilisés par les routes.
const mockDb = {};
let mockSeq = 0;
const mockUuid = () => `99999999-9999-4999-8999-${String(++mockSeq).padStart(12, '0')}`;
const mockJoin = (t, r) => {
  if (!r) return r;
  const one = (table, id) => mockDb[table].find((x) => x.id === id) || null;
  if (t === 'financing_submissions') return { ...r, saved_projects: one('saved_projects', r.project_id), financing_simulations: one('financing_simulations', r.simulation_id), financing_referrals: mockDb.financing_referrals.filter((x) => x.submission_id === r.id).map((x) => mockJoin('financing_referrals', x)) };
  if (t === 'financing_referrals') return { ...r, financing_partners: one('financing_partners', r.partner_id), financing_submissions: one('financing_submissions', r.submission_id) };
  if (t === 'financing_partners') return { ...r, financing_referrals: mockDb.financing_referrals.filter((x) => x.partner_id === r.id) };
  return r;
};
function mockFrom(table) {
  const rows = (mockDb[table] = mockDb[table] || []);
  const filters = [];
  let op = 'select', payload, single = false, max = Infinity, desc = null;
  const run = () => {
    let hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === 'insert') {
      hit = [].concat(payload).map((p) => ({ id: mockUuid(), created_at: new Date().toISOString(), ...p }));
      if (table === 'financing_referrals' && rows.some((r) => r.submission_id === hit[0].submission_id && r.partner_id === hit[0].partner_id)) return { data: null, error: { code: '23505' } };
      rows.push(...hit);
    } else if (op === 'update') hit.forEach((r) => Object.assign(r, payload));
    else if (op === 'delete') hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
    if (desc) hit = [...hit].reverse();
    const out = hit.slice(0, max).map((r) => mockJoin(table, r));
    return { data: single ? out[0] || null : out, error: null, count: out.length };
  };
  const q = {
    select: () => q, insert: (p) => { op = 'insert'; payload = p; return q; }, update: (p) => { op = 'update'; payload = p; return q; }, delete: () => { op = 'delete'; return q; },
    eq: (k, v) => { filters.push((r) => r[k] === v); return q; }, neq: (k, v) => { filters.push((r) => r[k] !== v); return q; },
    in: (k, v) => { filters.push((r) => v.includes(r[k])); return q; }, gt: (k, v) => { filters.push((r) => r[k] > v); return q; },
    not: () => q, or: () => q, order: (_k, o) => { desc = o?.ascending === false; return q; }, limit: (n) => { max = n; return q; },
    single: () => { single = true; return q; }, maybeSingle: () => { single = true; return q; },
    then: (a, b) => Promise.resolve(run()).then(a, b),
  };
  return q;
}
const mockSupabase = {
  from: mockFrom,
  auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
  storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: `https://signed/${p}` } }) }) },
};
jest.mock('../../supabase-config', () => ({ supabase: mockSupabase }));
jest.mock('../../middleware/auth', () => {
  const user = (req) => (req.headers['x-user'] ? { id: req.headers['x-user'], email: 'x@y.z' } : null);
  return {
    optionalAuth: (req, _r, n) => { req.user = user(req); n(); },
    requireAuth: (req, res, n) => { req.user = user(req); return req.user ? n() : res.status(401).json({ success: false }); },
    requireAdmin: (req, res, n) => { req.user = user(req); return req.user?.id === '33333333-3333-4333-8333-333333333333' ? n() : res.status(403).json({ success: false }); },
  };
});
const mockNotify = jest.fn(async () => ({ id: 'n' }));
jest.mock('../../services/notification-service', () => ({ sendUserNotification: mockNotify }));
jest.mock('../../services/whapiService', () => ({ sendWhatsAppMessage: jest.fn() }));

let app;
const as = (r, id) => r.set('x-user', id);
const post = (url, id, body = {}) => as(request(app).post(`/api/financement${url}`), id).send(body);
const get = (url, id) => (id ? as(request(app).get(`/api/financement${url}`), id) : request(app).get(`/api/financement${url}`));

beforeAll(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.SENDGRID_API_KEY;
  process.env.FINANCING_REFERRALS_OPEN = 'true';
  app = express();
  app.use(express.json());
  app.use('/api/financement', require('../../routes/financement'));
  app.use('/api/financement', require('../../routes/financeurs'));
});

beforeEach(() => {
  mockNotify.mockClear();
  for (const k of Object.keys(mockDb)) mockDb[k] = [];
  Object.assign(mockDb, {
    users: [{ id: ADMIN, is_admin: true }],
    saved_projects: [{ id: PROJET, user_id: PORTEUR, proposition_titre: 'Boulangerie', secteur_selectionne: 'Commerce', location: 'Libreville' }],
    financing_simulations: [], financing_submissions: [], financing_referrals: [],
    financing_partners: [
      { id: BANQUE, name: 'Banque A', type: 'banque', status: 'active', email: 'secret@banque', notes: 'confidentiel', show_publicly: false, min_amount: null, max_amount: null, sectors: [] },
      { id: PAUSE, name: 'Pause', type: 'fonds', status: 'paused', show_publicly: true, sectors: [] },
    ],
    due_diligence_documents: ['cni', 'rib', 'rccm', 'business_plan'].map((t, i) => ({ id: `d${i}`, user_id: PORTEUR, project_id: PROJET, doc_type: t, file_name: t, file_url: `${PORTEUR}/${t}.pdf`, verification_status: 'pending' })),
  });
});

const simulate = (user = PORTEUR) => post('/simulate', user, { type: 'entreprise', montant_demande: 5000000, apport_personnel: 1000000, duree_mois: 24, project_id: PROJET, persist: true });
const deposer = async () => { await simulate(); return (await post('/submit-full', PORTEUR, { project_id: PROJET, consent: true })).body.submission; };
const presenter = async () => {
  const sub = await deposer();
  const r = await post(`/admin/submissions/${sub.id}/referrals`, ADMIN, { partner_id: BANQUE });
  return { sub, r, token: r.body.url?.split('/financeur/')[1] };
};

test('pas de dépôt sans accord, sans simulation, ni pour le projet d\'un autre', async () => {
  await simulate();
  expect((await post('/submit-full', PORTEUR, { project_id: PROJET })).status).toBe(400);
  expect((await post('/submit-full', PORTEUR, { project_id: PROJET, consent: false })).status).toBe(400);
  expect((await post('/submit-full', AUTRE, { project_id: PROJET, consent: true })).status).toBe(404);
  mockDb.financing_simulations.length = 0;
  expect((await post('/submit-full', PORTEUR, { project_id: PROJET, consent: true })).body.code).toBe('simulation_required');
  expect(mockDb.financing_submissions).toHaveLength(0);
});

test('une simulation ne s\'enregistre pas sur le projet d\'un autre', async () => {
  expect((await simulate(AUTRE)).status).toBe(403);
  expect(mockDb.financing_simulations).toHaveLength(0);
});

test('dépôt : montant de la simulation, accord daté, admins prévenus, pas de doublon', async () => {
  const sub = await deposer();
  expect(sub).toMatchObject({ status: 'submitted', montant_demande: 5000000 });
  expect(sub.consent_at).toBeTruthy();
  expect(mockDb.notifications[0]).toMatchObject({ user_id: ADMIN, category: 'admin' });
  expect((await post('/submit-full', PORTEUR, { project_id: PROJET, consent: true })).status).toBe(409);
});

test('présentation : lien privé haché, dossier en examen, porteur prévenu', async () => {
  const { sub, r, token } = await presenter();
  expect(r.status).toBe(200);
  expect(token).toMatch(/^[\w-]{43}$/);
  expect(JSON.stringify(mockDb.financing_referrals)).not.toContain(token);
  expect(r.body.referral.token_hash).toBeUndefined();
  expect(mockDb.financing_submissions[0].status).toBe('in_review');
  expect(mockNotify).toHaveBeenCalledWith(PORTEUR, expect.objectContaining({ category: 'project' }));
  expect((await post(`/admin/submissions/${sub.id}/referrals`, ADMIN, { partner_id: BANQUE })).status).toBe(409);
  const mine = (await get('/my-submissions', PORTEUR)).body.submissions[0];
  expect(mine.financeurs).toEqual([expect.objectContaining({ nom: 'Banque A', status: 'sent' })]);
  expect(JSON.stringify(mine)).not.toContain('token_hash');
});

test('refus : non-admin, financeur en pause, accord absent', async () => {
  const sub = await deposer();
  expect((await post(`/admin/submissions/${sub.id}/referrals`, PORTEUR, { partner_id: BANQUE })).status).toBe(403);
  expect((await post(`/admin/submissions/${sub.id}/referrals`, ADMIN, { partner_id: PAUSE })).status).toBe(409);
  mockDb.financing_submissions[0].consent_at = null;
  expect((await post(`/admin/submissions/${sub.id}/referrals`, ADMIN, { partner_id: BANQUE })).status).toBe(409);
});

test('le financeur voit le dossier sans identité, RIB, ni coordonnées', async () => {
  const { token } = await presenter();
  const r = await get(`/financeur/${token}`);
  expect(r.status).toBe(200);
  expect(r.headers['cache-control']).toContain('no-store');
  expect(r.body.dossier).toMatchObject({ titre: 'Boulangerie', montant: 5000000, financeur: 'Banque A' });
  expect(r.body.dossier.pieces.map((p) => p.label).sort()).toEqual(['Business plan', 'RCCM']);
  expect(JSON.stringify(r.body)).not.toMatch(/cni|rib\.|x@y\.z|confidentiel/);
  const pdf = await get(`/financeur/${token}/dossier.pdf`);
  expect(pdf.headers['content-type']).toBe('application/pdf');
});

test('lien inconnu ou expiré refusé ; retrait de l\'accord : effet immédiat', async () => {
  const { sub, token } = await presenter();
  expect((await get('/financeur/court')).status).toBe(404);
  expect((await get(`/financeur/${'a'.repeat(43)}`)).status).toBe(404);
  const ref = mockDb.financing_referrals[0];
  const until = ref.token_expires_at;
  ref.token_expires_at = '2020-01-01T00:00:00.000Z';
  expect((await get(`/financeur/${token}`)).status).toBe(404);
  ref.token_expires_at = until;
  expect((await post(`/my-submissions/${sub.id}/withdraw`, AUTRE)).status).toBe(404);
  expect((await post(`/my-submissions/${sub.id}/withdraw`, PORTEUR)).status).toBe(200);
  expect((await get(`/financeur/${token}`)).status).toBe(404);
  expect((await post(`/admin/referrals/${ref.id}/link`, ADMIN)).status).toBe(409);
});

test('réponse du financeur enregistrée, sans pouvoir s\'accorder lui-même', async () => {
  const { token } = await presenter();
  const url = `/api/financement/financeur/${token}/reponse`;
  expect((await request(app).post(url).send({ answer: 'accepted' })).status).toBe(400);
  expect((await request(app).post(url).send({ answer: 'interested', message: 'Bilan ?' })).status).toBe(200);
  expect(mockDb.financing_referrals[0]).toMatchObject({ status: 'interested', partner_message: 'Bilan ?' });
});

test('liste publique : seulement les financeurs actifs qui ont accepté d\'être cités', async () => {
  expect((await get('/partners')).body.partners).toEqual([]);
  expect((await get('/admin/partners', PORTEUR)).status).toBe(403);
});

test('on ne peut pas rattacher la pièce d\'un autre à son dossier', async () => {
  const doc = (file_url) => post('/due-diligence', PORTEUR, { project_id: PROJET, doc_type: 'rccm', file_url, file_name: 'a.pdf' });
  expect((await doc(`${AUTRE}/cni.pdf`)).status).toBe(403);
  expect((await doc(`${PORTEUR}/../${AUTRE}/cni.pdf`)).status).toBe(403);
});

test('présentation fermée par défaut : ni dépôt, ni lien ; simulation et retrait restent possibles', async () => {
  const { sub, token } = await presenter();
  const refId = mockDb.financing_referrals[0].id;
  delete process.env.FINANCING_REFERRALS_OPEN;
  try {
    for (const r of [
      await post('/submit-full', PORTEUR, { project_id: PROJET, consent: true }),
      await post(`/admin/submissions/${sub.id}/referrals`, ADMIN, { partner_id: BANQUE }),
      await post(`/admin/referrals/${refId}/link`, ADMIN),
      await get(`/financeur/${token}`),
      await get(`/financeur/${token}/dossier.pdf`),
      await request(app).post(`/api/financement/financeur/${token}/reponse`).send({ answer: 'interested' }),
    ]) {
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('referrals_closed');
    }
    expect((await simulate()).status).toBe(200);
    expect((await post(`/my-submissions/${sub.id}/withdraw`, PORTEUR)).status).toBe(200);
  } finally {
    process.env.FINANCING_REFERRALS_OPEN = 'true';
  }
});

test('dossier sans actions : reprend les étapes du plan d\'action, garde celles du projet sinon', async () => {
  const { withActionPlan } = require('../../routes/financement');
  mockDb.action_plan_checklists = [{ project_id: PROJET, step_number: 1, step_title: 'Installer le local', step_objective: 'Bail signé' }];
  expect((await withActionPlan({ id: PROJET, proposition_actions_immediates: [] })).proposition_actions_immediates)
    .toEqual(['Installer le local : Bail signé']);
  expect((await withActionPlan({ id: PROJET, proposition_actions_immediates: ['Louer'] })).proposition_actions_immediates).toEqual(['Louer']);
});
