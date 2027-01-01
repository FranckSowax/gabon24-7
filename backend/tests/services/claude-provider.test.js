/**
 * Claude en direct et retour sur OpenRouter. Aucun appel réseau : le transport
 * est simulé, les deux SDK sont les vrais.
 */
const mockRows = [];
jest.mock('../../supabase-config', () => ({ supabase: { from: () => ({ insert: async (row) => { mockRows.push(row); return {}; } }) } }));

const { createAiClient } = require('../../services/ai-provider');
const { trackAiRequest, withAiService, setAiService } = require('../../services/ai-usage-log');
const { resetClaudePause, PAUSE_MS } = require('../../services/claude-provider');

const ENV = { OPENROUTER_API_KEY: 'cle-openrouter', ANTHROPIC_API_KEY: 'cle-claude' };
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const claudeOk = (text, extra = {}) => json(200, {
  id: 'msg', type: 'message', role: 'assistant', stop_reason: 'end_turn',
  content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }],
  usage: { input_tokens: 1000, output_tokens: 100 }, ...extra,
});
const claudeError = (status, message, headers) => json(status, { type: 'error', error: { type: 'x', message } }, headers);
const NO_CREDIT = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });

function setup(claudeReply, env = ENV) {
  const calls = [];
  const fetchMock = async (url, init) => {
    const claude = String(url).startsWith('https://api.anthropic.com/');
    calls.push({ to: claude ? 'claude' : 'openrouter', url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    if (claude) return claudeReply();
    if (calls.at(-1).body.stream) return new Response('data: {"choices":[{"delta":{"content":"relais"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    return json(200, { choices: [{ message: { content: 'relais' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } });
  };
  const ai = createAiClient({ fetch: fetchMock, maxRetries: 0 }, env);
  return { calls, ask: (params = {}) => ai.chat.completions.create({ messages: [{ role: 'user', content: 'Bonjour' }], ...params }) };
}
const to = (calls) => calls.map((c) => c.to);
const text = (r) => r.choices[0].message.content;
const readAll = async (stream) => { let out = ''; for await (const c of stream) out += c.choices[0]?.delta?.content || ''; return out; };
const tick = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => { resetClaudePause(); mockRows.length = 0; process.env.AI_USAGE_LOG = 'on'; jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { process.env.AI_USAGE_LOG = 'off'; jest.restoreAllMocks(); });

it('sans clé Claude, rien ne change', async () => {
  const { calls, ask } = setup(() => claudeOk('x'), { OPENROUTER_API_KEY: 'x' });
  expect(text(await ask())).toBe('relais');
  expect(to(calls)).toEqual(['openrouter']);
});

it('traduit la demande et la réponse', async () => {
  const { calls, ask } = setup(() => claudeOk('bonjour'));
  const r = await ask({
    model: 'gpt-4.1-mini', temperature: 0.2, max_tokens: 10,
    messages: [{ role: 'system', content: 'Consigne' }, { role: 'assistant', content: 'coupé' }, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }],
  });
  expect(to(calls)).toEqual(['claude']);
  expect(calls[0].headers.get('authorization')).toBe('Bearer cle-claude');
  expect(calls[0].body).toEqual({
    model: 'claude-haiku-5-5', max_tokens: 4010, output_config: { effort: 'low' }, system: 'Consigne',
    messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }],
  });
  expect(text(r)).toBe('bonjour');
  expect(r.choices[0].finish_reason).toBe('stop');
});

it('enregistre le coût au tarif public', async () => {
  await setup(() => claudeOk('ok')).ask();
  await tick();
  expect(mockRows).toEqual([expect.objectContaining({ function_name: 'claude-haiku-5-5', tokens_input: 1000, tokens_output: 100, cost_usd: 0.00015, success: true })]);
});

describe('choix du modèle', () => {
  const askFrom = async (url, service, env) => {
    const { calls, ask } = setup(() => claudeOk('ok'), { ...ENV, ...env });
    await new Promise((resolve, reject) => trackAiRequest({ method: 'POST', originalUrl: url }, {}, () => {
      if (service) setAiService(service);
      ask().then(resolve, reject);
    }));
    return calls[0].body.model;
  };

  it.each([
    '/api/opportunities/analyze', '/api/opportunities/generate-proposals?x=1', '/api/projects/generate-framework',
    '/api/project-documents/generate-business-plan-section', '/api/project-chat/send-message', '/api/action-plans/generate',
    '/api/financement/mentor-chat', '/api/skill-test/generate', '/api/training/generate', '/api/generate-letter',
    '/api/word-documents/cv', '/api/ai/generate-document', '/api/ai/regenerate-document',
  ])('Sonnet pour %s', async (url) => {
    expect(await askFrom(url, 'service_facture')).toBe('claude-sonnet-5-6');
  });

  it.each(['/api/articles/similar', '/api/tldr/generate', '/api/polls/generate-ai', '/api/ai/generate-titles', '/api/actu-plus', '/api/projectsx'])('Haiku pour %s', async (url) => {
    expect(await askFrom(url)).toBe('claude-haiku-5-5');
  });

  it('Haiku pour une tâche automatique', async () => {
    const { calls, ask } = setup(() => claudeOk('ok'));
    await withAiService('resume_article', () => ask());
    expect(calls[0].body.model).toBe('claude-haiku-5-5');
  });

  it('les deux modèles se règlent sur le serveur, et le coût suit Sonnet', async () => {
    const env = { AI_CLAUDE_MODEL: 'a', AI_CLAUDE_MODEL_BUSINESS: 'b' };
    expect(await askFrom('/api/tldr', null, env)).toBe('a');
    expect(await askFrom('/api/opportunities/analyze', null, env)).toBe('b');
    mockRows.length = 0;
    await askFrom('/api/opportunities/analyze');
    await tick();
    expect(mockRows.at(-1)).toMatchObject({ function_name: 'claude-sonnet-5-6', cost_usd: 0.003 });
  });
});

it('rend un JSON lisible directement', async () => {
  const { calls, ask } = setup(() => claudeOk('```json\n{"a":1}\n```'));
  expect(JSON.parse(text(await ask({ response_format: { type: 'json_object' } })))).toEqual({ a: 1 });
  expect(calls[0].body.system).toMatch(/JSON/);
  expect(calls[0].body.response_format).toBeUndefined();
});

it.each([
  ['crédits épuisés', 400, NO_CREDIT],
  ['facturation', 402, 'billing'],
  ['plafond de dépense', 400, 'You have reached your specified workspace API usage limits.'],
  ['clé refusée', 401, 'invalid x-api-key'],
  ['plafond mensuel', 429, 'monthly spend cap'],
])('%s : passe à OpenRouter, puis retente Claude après une heure', async (_nom, status, message) => {
  let broken = true;
  const { calls, ask } = setup(() => (broken ? claudeError(status, message) : claudeOk('claude')));
  const now = jest.spyOn(Date, 'now');
  const t0 = new Date().getTime();
  now.mockReturnValue(t0);
  expect(text(await ask())).toBe('relais');
  expect(text(await ask())).toBe('relais');
  expect(to(calls)).toEqual(['claude', 'openrouter', 'openrouter']);
  broken = false;
  now.mockReturnValue(t0 + PAUSE_MS + 1);
  expect(text(await ask())).toBe('claude');
});

it.each([
  ['surcharge', () => claudeError(529, 'overloaded')],
  ['trop de demandes', () => claudeError(429, 'rate', { 'retry-after': '5' })],
  ['demande invalide', () => claudeError(400, 'messages: bad')],
  ['réseau', () => { throw new TypeError('fetch failed'); }],
  ['refus', () => claudeOk('', { stop_reason: 'refusal', content: [] })],
  ['réponse vide', () => claudeOk('', { stop_reason: 'max_tokens', content: [] })],
])('%s : OpenRouter prend cet appel seulement', async (_nom, reply) => {
  const { calls, ask } = setup(reply);
  expect(text(await ask())).toBe('relais');
  await ask();
  expect(to(calls)).toEqual(['claude', 'openrouter', 'claude', 'openrouter']);
});

describe('en flux', () => {
  const start = { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 1000, output_tokens: 1 } } };
  const delta = (t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } });
  const end = (stop) => [{ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 100 } }, { type: 'message_stop' }];

  it('rend les morceaux et enregistre le coût', async () => {
    const { calls, ask } = setup(() => sse([start, delta('bon'), delta('jour'), ...end('end_turn')]));
    expect(await readAll(await ask({ stream: true }))).toBe('bonjour');
    await tick();
    expect(to(calls)).toEqual(['claude']);
    expect(mockRows[0]).toMatchObject({ cost_usd: 0.00015, success: true });
  });

  it('passe à OpenRouter si les crédits manquent ou si Claude refuse avant d\'écrire', async () => {
    const refused = setup(() => sse([start, ...end('refusal')]));
    expect(await readAll(await refused.ask({ stream: true }))).toBe('relais');
    const empty = setup(() => claudeError(400, NO_CREDIT));
    expect(await readAll(await empty.ask({ stream: true }))).toBe('relais');
    expect(to(empty.calls)).toEqual(['claude', 'openrouter']);
  });
});
