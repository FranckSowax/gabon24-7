/** Papier à en-tête et CV : débit unique, modifications libres, accès au projet. */
const express = require('express');
const request = require('supertest');
const sharp = require('sharp');

const MOI = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const PROJET = '33333333-3333-4333-8333-333333333333';
const DOC = '44444444-4444-4444-8444-444444444444';
const LOGO = '55555555-5555-4555-8555-555555555555';

const mockDb = {};
const mockFiles = {};
jest.mock('../../supabase-config', () => {
  const from = (name) => {
    const filters = []; let op; let payload;
    const run = () => {
      const rows = (mockDb[name] = mockDb[name] || []);
      if (op === 'insert') { const row = { id: '44444444-4444-4444-8444-444444444444', ...payload }; rows.push(row); return row; }
      const hit = rows.find((r) => filters.every(([k, v]) => r[k] === v));
      if (op === 'update' && hit) Object.assign(hit, payload);
      if (op === 'delete' && hit) rows.splice(rows.indexOf(hit), 1);
      return hit;
    };
    const b = { select: () => b, eq: (k, v) => { filters.push([k, v]); return b; } };
    b.insert = (v) => { op = 'insert'; payload = v; return b; };
    b.update = (v) => { op = 'update'; payload = v; return b; };
    b.delete = () => { op = 'delete'; return b; };
    b.order = () => b;
    b.limit = async () => ({ data: (mockDb[name] || []).filter((r) => filters.every(([k, v]) => r[k] === v)), error: null });
    b.maybeSingle = b.single = async () => { const data = run(); return { data: data ? JSON.parse(JSON.stringify(data)) : null, error: null }; };
    b.then = (ok) => Promise.resolve(op === 'delete' ? { data: run(), error: null } : { data: null, error: { message: 'absente' } }).then(ok);
    return b;
  };
  return { supabase: {
    from,
    auth: { getUser: async (t) => (/^t-/.test(t) ? { data: { user: { id: t.slice(2) } }, error: null } : { data: { user: null }, error: { message: 'x' } }) },
    storage: { from: () => ({
      upload: async (p, b) => { mockFiles[p] = b; return { error: null }; },
      remove: async (ps) => { ps.forEach((p) => delete mockFiles[p]); return { error: null }; },
      download: async (p) => (mockFiles[p] ? { data: { arrayBuffer: async () => mockFiles[p] }, error: null } : { data: null, error: { message: 'absent' } }),
    }) },
  } };
});
const mockConsume = jest.fn();
const mockRefund = jest.fn();
jest.mock('../../services/credit-manager-premium', () => ({ consumeCredits: (...a) => mockConsume(...a), refundCredits: (...a) => mockRefund(...a) }));
const mockJson = jest.fn();
jest.mock('../../services/gemini-service', () => ({ generateJSON: (...a) => mockJson(...a) }));

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/w', require('../../routes/word-documents'));
const as = (r, id = MOI) => r.set('Authorization', `Bearer t-${id}`);

const letter = { company: 'Ma Société', color: '#166534', layout: 'prestige', phone: '01\u0007' };
const answers = {
  template: 'moderne', color: '#1e3a5f', fullName: 'Nom Secret', phone: '077000000', email: 'secret@exemple.ga', target: 'Comptable',
  education: [], languages: [], extras: [], skills: 'Excel, Caisse',
  experiences: [{ role: 'Caissier', company: 'Boutique A', tasks: 'Tenir la caisse' }, { role: 'Vendeur', company: 'Boutique B', tasks: 'Vendre' }],
};
const written = { headline: 'Comptable', profile: 'Profil.', skills: ['Excel'], experiences: [{ role: 'PDG', company: 'Inventée', bullets: ['Tient la caisse.'] }] };
const png = async () => `data:image/png;base64,${(await sharp({ create: { width: 60, height: 30, channels: 3, background: 'red' } }).png().toBuffer()).toString('base64')}`;

beforeEach(() => {
  jest.clearAllMocks();
  for (const o of [mockDb, mockFiles]) for (const k of Object.keys(o)) delete o[k];
  mockDb.users = [{ id: MOI, is_admin: false }, { id: AUTRE, is_admin: false }];
  mockDb.saved_projects = [{ id: PROJET, user_id: MOI }];
  mockConsume.mockResolvedValue({ success: true, transaction_id: 'tx', from_bonus: 0, from_balance: 25, total_balance: 50 });
  mockRefund.mockResolvedValue({ success: true });
  mockJson.mockResolvedValue(written);
});

it('crée le papier à en-tête (10 crédits), puis modifie et télécharge sans débit', async () => {
  const created = await as(request(app).post('/w/letterhead')).send({ projectId: PROJET, data: letter, image: await png() });
  expect(created.body).toMatchObject({ success: true, creditsUsed: 10, document: { id: DOC, data: { company: 'Ma Société', phone: '01' } } });
  expect(created.body.document.image).toMatch(/^data:image\/png/);
  const before = Object.keys(mockFiles);

  const saved = await as(request(app).put(`/w/${DOC}`)).send({ data: { ...letter, company: 'Autre nom' }, removeImage: true });
  expect(saved.body.document).toMatchObject({ title: 'Papier à en-tête – Autre nom', image: null });
  expect(before).toHaveLength(1);
  expect(Object.keys(mockFiles)).toHaveLength(0);

  const file = await as(request(app).get(`/w/${DOC}/file`)).buffer().parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
  expect(file.status).toBe(200);
  expect(file.body.subarray(0, 2).toString()).toBe('PK');
  expect(mockConsume).toHaveBeenCalledTimes(1);
});

it("rédige le CV sans envoyer l'identité à l'IA et garde les faits du client", async () => {
  const res = await as(request(app).post('/w/cv')).send({ projectId: PROJET, data: answers });
  expect(res.body).toMatchObject({ success: true, creditsUsed: 25 });
  expect(res.body.document.data.experiences).toMatchObject([
    { role: 'Caissier', company: 'Boutique A', bullets: ['Tient la caisse.'] },
    { role: 'Vendeur', company: 'Boutique B', bullets: ['Vendre'] },
  ]);
  expect(mockJson.mock.calls[0][0]).not.toMatch(/Nom Secret|secret@|077000000/);
});

it('rembourse un CV non rédigé', async () => {
  mockJson.mockResolvedValue({});
  const res = await as(request(app).post('/w/cv')).send({ projectId: PROJET, data: answers });
  expect(res.status).toBe(500);
  expect(res.body.credits_refunded).toBe(true);
});

it('ne débite rien pour une image illisible, un champ vide ou le projet d\'autrui', async () => {
  const post = (body, id) => as(request(app).post('/w/letterhead'), id).send({ projectId: PROJET, data: letter, ...body });
  expect((await post({ image: 'data:image/png;base64,AAAA' })).status).toBe(400);
  expect((await post({ data: { ...letter, company: ' ' } })).status).toBe(400);
  expect((await post({}, AUTRE)).status).toBe(403);
  expect((await request(app).post('/w/letterhead').send({ projectId: PROJET, data: letter })).status).toBe(401);
  expect(mockConsume).not.toHaveBeenCalled();
});

it("n'ouvre ni le document d'autrui, ni un fichier désigné par des métadonnées modifiées", async () => {
  await as(request(app).post('/w/letterhead')).send({ projectId: PROJET, data: letter });
  expect((await as(request(app).get(`/w/${DOC}`), AUTRE)).status).toBe(403);
  mockFiles[`${AUTRE}/cni.png`] = Buffer.from('x');
  mockDb.project_documents[0].metadata.word_image = `${AUTRE}/cni.png`;
  expect((await as(request(app).get(`/w/${DOC}`))).body.document.image).toBeNull();
  mockDb.project_documents.push({ id: LOGO, user_id: MOI, project_id: PROJET, metadata: { storage_path: `${AUTRE}/cni.png` } });
  expect((await as(request(app).post('/w/letterhead')).send({ projectId: PROJET, data: letter, logoDocumentId: LOGO })).status).toBe(404);
});

it('crée un CV sans projet, visible et supprimable par son seul auteur', async () => {
  const res = await as(request(app).post('/w/cv')).send({ data: answers, image: await png() });
  expect(res.body).toMatchObject({ success: true, creditsUsed: 25 });
  expect(mockDb.project_documents[0]).toMatchObject({ user_id: MOI, project_id: null });

  expect((await as(request(app).get('/w/mine/cv'))).body.documents).toHaveLength(1);
  expect((await as(request(app).get('/w/mine/cv'), AUTRE)).body.documents).toHaveLength(0);
  for (const call of ['get', 'put', 'delete']) expect((await as(request(app)[call](`/w/${DOC}`), AUTRE)).status).toBe(404);
  expect((await as(request(app).get(`/w/${DOC}/file`), AUTRE)).status).toBe(404);

  expect((await as(request(app).delete(`/w/${DOC}`))).body.success).toBe(true);
  expect(mockDb.project_documents).toHaveLength(0);
  expect(Object.keys(mockFiles)).toHaveLength(0);
});

it('exige toujours un projet pour le papier à en-tête', async () => {
  expect((await as(request(app).post('/w/letterhead')).send({ data: letter })).status).toBe(400);
  expect(mockConsume).not.toHaveBeenCalled();
});

it("reformule un champ sans débit, sans l'enregistrer, et seulement pour son auteur", async () => {
  await as(request(app).post('/w/cv')).send({ data: answers });
  const before = JSON.stringify(mockDb.project_documents[0].metadata.data);
  mockConsume.mockClear();
  mockJson.mockResolvedValue({ texte: '- Tient la caisse.\n• Accueille les clients.' });
  const ask = (body, id) => as(request(app).post(`/w/cv/${DOC}/improve`), id).send({ field: 'bullets', text: 'caisse, accueil', context: 'Caissier', ...body });

  expect((await ask({})).body).toMatchObject({ success: true, text: 'Tient la caisse.\nAccueille les clients.', left: 39 });
  expect(JSON.stringify(mockDb.project_documents[0].metadata.data)).toBe(before);
  expect((await ask({}, AUTRE)).status).toBe(404);
  expect((await ask({ field: 'fullName' })).status).toBe(400);
  mockDb.project_documents[0].metadata.improvements = 40;
  expect((await ask({})).status).toBe(429);
  expect(mockConsume).not.toHaveBeenCalled();
});

it('ouvre un CV enregistré avec un ancien modèle', async () => {
  await as(request(app).post('/w/cv')).send({ data: { ...answers, template: 'moderne' } });
  mockDb.project_documents[0].metadata.data.template = 'epure';
  expect((await as(request(app).get(`/w/${DOC}`))).body.document.data.template).toBe('cabinet');
});
