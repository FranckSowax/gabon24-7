const express = require('express');
const request = require('supertest');

const mockRows = [];
let mockInsertError = null;
jest.mock('../../supabase-config', () => ({ supabase: { from: () => ({ insert: async (row) => { mockRows.push(row); return { error: mockInsertError }; } }) } }));
const mockCreate = jest.fn();
jest.mock('openai', () => jest.fn(() => ({ chat: { completions: { create: mockCreate } } })));
const mockConsume = jest.fn();
const mockRefund = jest.fn();
jest.mock('../../services/credit-manager-premium', () => ({ consumeCredits: (...a) => mockConsume(...a), refundCredits: (...a) => mockRefund(...a) }));
jest.mock('../../services/pricing-service', () => ({ SERVICE_KEY_MAPPING: {}, getServiceCost: async () => 50, getServiceConfig: async () => ({ name: 'Création de projet' }) }));

const { createAiClient } = require('../../services/ai-provider');
const { trackAiRequest, withAiService, summarizeAiUsage } = require('../../services/ai-usage-log');
const { bill } = require('../../middleware/bill');

const ai = () => createAiClient({}, { OPENROUTER_API_KEY: 'x' });
const tick = () => new Promise((r) => setTimeout(r, 10));
const answer = { choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.00012 } };
const USER = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  process.env.AI_USAGE_LOG = 'on';
  mockRows.length = 0; mockInsertError = null;
  mockCreate.mockReset().mockResolvedValue(answer);
  mockConsume.mockReset().mockResolvedValue({ success: true, total_balance: 10, transaction_id: 't' });
  mockRefund.mockReset().mockResolvedValue({ success: true });
});
afterAll(() => { process.env.AI_USAGE_LOG = 'off'; });

function app() {
  const a = express();
  a.use(express.json(), trackAiRequest, (req, res, next) => { req.user = { id: USER }; next(); });
  a.post('/projet', bill('project_creation'), async (req, res) => {
    try { await ai().chat.completions.create({ messages: [] }); res.json({ success: true }); } catch (e) { res.status(500).json({ success: false, error: e.message }); }
  });
  a.post('/libre/:id', async (req, res) => { await ai().chat.completions.create({ messages: [] }); res.json({ success: true }); });
  return a;
}

it('enregistre le coût réel sous le service facturé', async () => {
  await request(app()).post('/projet').send({}).expect(200);
  await tick();
  expect(mockRows).toEqual([expect.objectContaining({ service_name: 'project_creation', function_name: 'z-ai/glm-5.3-flash', user_id: USER, tokens_input: 100, tokens_output: 20, cost_usd: 0.00012, success: true })]);
  expect(mockRefund).not.toHaveBeenCalled();
});

it('rembourse les crédits et note l\'échec quand l\'IA ne répond pas', async () => {
  mockCreate.mockRejectedValue(new Error('panne'));
  const res = await request(app()).post('/projet').send({}).expect(500);
  await tick();
  expect(res.body.credits_refunded).toBe(true);
  expect(mockRefund).toHaveBeenCalledTimes(1);
  expect(mockRows[0]).toMatchObject({ success: false, error_message: 'panne', cost_usd: null });
});

it('retire les identifiants du chemin des services gratuits', async () => {
  await request(app()).post(`/libre/${USER}?jeton=secret`).send({}).expect(200);
  await tick();
  expect(mockRows[0].service_name).toBe('POST /libre/:id');
});

it('nomme les tâches automatiques, même en parallèle', async () => {
  await Promise.all(['a', 'b'].map((n) => withAiService(n, () => ai().chat.completions.create({ messages: [] }))));
  await ai().chat.completions.create({ messages: [] });
  await tick();
  expect(mockRows.map((r) => r.service_name).sort()).toEqual(['a', 'automatique', 'b']);
});

it('lit le coût à la fin d\'une réponse en flux', async () => {
  mockCreate.mockResolvedValue((async function* () { yield { choices: [1] }; yield { choices: [], usage: answer.usage }; })());
  const stream = await ai().chat.completions.create({ messages: [], stream: true });
  let n = 0;
  for await (const c of stream) n += c.choices.length;
  await tick();
  expect(n).toBe(1);
  expect(mockRows[0].cost_usd).toBe(0.00012);
});

it('une panne de la base ne gêne pas la réponse', async () => {
  mockInsertError = { message: 'base indisponible' };
  await expect(ai().chat.completions.create({ messages: [] })).resolves.toBe(answer);
});

it('additionne par service au-delà de 1 000 lignes', async () => {
  const all = Array.from({ length: 1500 }, (_, i) => ({ service_name: i < 1200 ? 'a' : 'b', function_name: 'm', tokens_input: 1, tokens_output: 1, cost_usd: i === 0 ? null : '0.001', success: true }));
  const q = { select: () => q, gte: () => q, order: () => q, range: async (x, y) => ({ data: all.slice(x, y + 1), error: null }) };
  const out = await summarizeAiUsage({ from: () => q }, 30);
  expect(out.calls).toBe(1500);
  expect(out.services.map((s) => [s.service, s.calls, s.unpriced])).toEqual([['a', 1200, 1], ['b', 300, 0]]);
  expect(out.cost_usd).toBeCloseTo(1.499);
});

it('classe un résumé d\'article sous son nom, quel que soit le point d\'entrée', async () => {
  const key = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'x';
  mockCreate.mockResolvedValue({ ...answer, choices: [{ message: { content: '{"summary":"Un fait.","category":"Économie","keywords":[],"tldr_points":[]}' } }] });
  let Enrichment;
  jest.isolateModules(() => { Enrichment = require('../../services/article-ai-enrichment'); });
  await new Enrichment().enrichWithAI('Titre', 'Un texte assez long pour être résumé. '.repeat(30));
  await tick();
  expect(mockRows.map((r) => r.service_name)).toEqual(['resume_article']);
  if (key === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = key;
});
