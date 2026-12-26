/** Un service IA est débité une fois, et rendu intégralement s'il n'aboutit pas. */
const express = require('express');
const request = require('supertest');

const mockConsume = jest.fn();
const mockRefund = jest.fn();
const mockAi = { generateText: jest.fn(), generateJSON: jest.fn() };
jest.mock('../../services/credit-manager-premium', () => ({
  consumeCredits: (...a) => mockConsume(...a), refundCredits: (...a) => mockRefund(...a),
}));
jest.mock('../../services/gemini-service', () => mockAi);
jest.mock('../../supabase-config', () => {
  const b = {};
  for (const m of ['select', 'eq', 'insert', 'update', 'order', 'limit']) b[m] = () => b;
  b.single = async () => ({ data: { id: 'x' }, error: null });
  b.then = (ok) => Promise.resolve({ data: null, error: { message: 'absente' } }).then(ok);
  return { supabase: { from: () => b, auth: { getUser: async () => ({ data: { user: null }, error: {} }) } } };
});

const { bill } = require('../../middleware/bill');
const MOI = '11111111-1111-4111-8111-111111111111';

const serve = (setup, user = { id: MOI }) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = user; next(); });
  setup(app);
  app.use((err, _req, res, _next) => res.status(500).json({ success: false, error: err.message }));
  return app;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockConsume.mockResolvedValue({ success: true, transaction_id: 'tx', from_bonus: 5, from_balance: 10, total_balance: 85 });
  mockRefund.mockResolvedValue({ success: true });
});

describe('bill', () => {
  it('débite avant le service et annonce le coût et le solde', async () => {
    const handler = jest.fn((_req, res) => { expect(mockConsume).toHaveBeenCalledTimes(1); res.json({ success: true }); });
    const res = await request(serve((a) => a.post('/', bill('motivation_letter'), handler))).post('/').send({ projectId: 'p1' });
    expect(res.body).toEqual({ success: true, creditsUsed: 15, remainingCredits: 85 });
    expect(mockConsume.mock.calls[0].slice(0, 3)).toEqual([MOI, 'motivation_letter', 15]);
    expect(mockRefund).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP 502', (_q, res) => res.status(502).json({ success: false, error: 'IA' })],
    ['success: false', (_q, res) => res.json({ success: false })],
    ['exception', () => { throw new Error('boum'); }],
  ])('rembourse avec la même répartition : %s', async (_n, handler) => {
    const res = await request(serve((a) => a.post('/', bill('motivation_letter'), handler))).post('/').send({});
    expect(res.body.credits_refunded).toBe(true);
    expect(mockRefund).toHaveBeenCalledTimes(1);
    expect(mockRefund).toHaveBeenCalledWith(MOI, 15, expect.any(String), 'tx', { fromBonus: 5, fromBalance: 10 });
  });

  it('refuse sans lancer le service si le solde est insuffisant', async () => {
    mockConsume.mockResolvedValue({ success: false, error: 'Solde insuffisant', balance: 3, bonus_balance: 1 });
    const handler = jest.fn();
    const res = await request(serve((a) => a.post('/', bill('motivation_letter'), handler))).post('/').send({});
    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ needsTopUp: true, requiredCredits: 15, balance: 4 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('refuse un visiteur, et ne rend pas le service si le débit échoue', async () => {
    const handler = jest.fn();
    expect((await request(serve((a) => a.post('/', bill('chat_message'), handler), null)).post('/')).status).toBe(401);
    mockConsume.mockResolvedValue({ success: false, error: 'connexion' });
    expect((await request(serve((a) => a.post('/', bill('chat_message'), handler))).post('/')).status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('documents de projet', () => {
  const app = serve((a) => a.use('/d', require('../../src/routes/project-documents')));
  const ask = (body) => request(app).post('/d/generate-ai-response').send({ userId: MOI, projectId: 'p1', prompt: 'x', ...body });
  const plan = { steps: [{ step: 1, checklist: [{ task: 'a' }] }] };

  it("facture le plan d'action, pas l'aide à la rédaction", async () => {
    mockAi.generateText.mockResolvedValue('aide');
    expect((await ask({})).body.success).toBe(true);
    expect(mockConsume).not.toHaveBeenCalled();
    mockAi.generateJSON.mockResolvedValue(plan);
    const res = await ask({ context: 'action_plan_generation' });
    expect(JSON.parse(res.body.response)).toEqual(plan);
    expect(res.body.creditsUsed).toBe(25);
  });

  it('rembourse un plan incomplet', async () => {
    mockAi.generateJSON.mockResolvedValue({ steps: [] });
    const res = await ask({ context: 'action_plan_generation' });
    expect(res.body).toMatchObject({ success: false, credits_refunded: true });
  });
});
