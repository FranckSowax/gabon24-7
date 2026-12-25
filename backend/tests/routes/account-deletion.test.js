/** Suppression de compte : confirmée, réelle, et jamais annoncée comme réussie si elle échoue. */
const mockDb = { rpc: jest.fn(), remove: jest.fn(), update: jest.fn(), insert: jest.fn() };
jest.mock('../../supabase-config', () => ({
  supabase: {
    rpc: (...a) => mockDb.rpc(...a),
    storage: { from: (bucket) => ({ remove: (names) => mockDb.remove(bucket, names) }) },
    from: (table) => ({
      update: (v) => ({ eq: (_c, id) => mockDb.update(table, v, id) }),
      insert: (v) => mockDb.insert(table, v),
      select: () => ({ eq: async () => ({ data: [{ id: 'admin-1' }] }) }),
    }),
  },
}));
jest.mock('../../middleware/auth', () => ({
  requireAuth: (req, res, next) => {
    if (!req.headers.authorization) return res.status(401).json({ success: false });
    req.user = { id: 'moi' };
    next();
  },
}));

const express = require('express');
const request = require('supertest');

const app = express();
app.use(express.json());
app.use('/api/account', require('../../routes/account'));

const del = (body, token = 'Bearer x') => {
  const r = request(app).delete('/api/account');
  return (token ? r.set('Authorization', token) : r).send(body);
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  Object.values(mockDb).forEach((f) => f.mockReset().mockResolvedValue({ error: null }));
});
afterEach(() => jest.restoreAllMocks());

describe('DELETE /api/account', () => {
  it('refuse sans connexion ou sans confirmation', async () => {
    expect((await del({ confirm: 'SUPPRIMER' }, null)).status).toBe(401);
    expect((await del({ confirm: 'oui' })).status).toBe(400);
    expect(mockDb.rpc).not.toHaveBeenCalled();
  });

  it('supprime le compte connecté, quel que soit l\'identifiant envoyé, puis ses fichiers', async () => {
    mockDb.rpc.mockResolvedValue({ data: { success: true, deletion_id: 'd1', files: [{ bucket: 'profiles', name: 'a.png' }] } });
    const res = await del({ confirm: 'SUPPRIMER', userId: 'autre' });
    expect(res.body).toEqual({ success: true });
    expect(mockDb.rpc).toHaveBeenCalledWith('delete_user_account', { p_user_id: 'moi', p_deleted_by: 'self' });
    expect(mockDb.remove).toHaveBeenCalledWith('profiles', ['a.png']);
    expect(mockDb.update).toHaveBeenCalledWith('account_deletions', expect.objectContaining({ files: null }), 'd1');
  });

  it('garde la liste des fichiers si le stockage échoue', async () => {
    mockDb.rpc.mockResolvedValue({ data: { success: true, deletion_id: 'd1', files: [{ bucket: 'profiles', name: 'a.png' }] } });
    mockDb.remove.mockResolvedValue({ error: { message: 'panne' } });
    expect((await del({ confirm: 'SUPPRIMER' })).status).toBe(200);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it.each([['payment_pending', 409], ['admin', 403], ['not_found', 404]])('explique le refus %s', async (code, status) => {
    mockDb.rpc.mockResolvedValue({ data: { success: false, code } });
    const res = await del({ confirm: 'SUPPRIMER' });
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ success: false, code, error: expect.any(String) });
  });

  it('signale une erreur de base', async () => {
    mockDb.rpc.mockResolvedValue({ error: { message: 'secret interne' } });
    const res = await del({ confirm: 'SUPPRIMER' });
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('secret interne');
  });
});

describe('POST /api/account/deletion-requests', () => {
  const post = (body) => request(app).post('/api/account/deletion-requests').send(body);

  it('enregistre la demande et prévient les admins', async () => {
    expect((await post({ email: ' A@Test.ga ', reason: '' })).status).toBe(201);
    expect(mockDb.insert).toHaveBeenCalledWith('deletion_requests', { email: 'a@test.ga', reason: null });
    expect(mockDb.insert).toHaveBeenCalledWith('notifications', [expect.objectContaining({ user_id: 'admin-1' })]);
  });

  it('n\'annonce jamais un succès si rien n\'est enregistré', async () => {
    mockDb.insert.mockResolvedValue({ error: { message: 'x' } });
    expect((await post({ email: 'a@test.ga' })).status).toBe(500);
    expect((await post({ email: 'pas-un-email' })).status).toBe(400);
  });
});
