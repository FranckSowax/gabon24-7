/**
 * Textes d'IA rédigés par Claude, en appel direct à l'API d'Anthropic.
 *
 * Actif dès que ANTHROPIC_API_KEY est posée sur le serveur. La clé vient de la
 * Console Claude, à laquelle sont liés les crédits API mensuels de l'abonnement ;
 * les identifiants de l'abonnement lui-même ne doivent jamais servir ici.
 *
 * Ce module parle le format OpenAI, celui des fichiers appelants. Toute erreur
 * est levée : services/ai-provider.js refait alors la demande sur OpenRouter.
 *
 * Deux modèles (choix de Franck, 01/01/2027) : Haiku pour les petites tâches
 * (résumés, catégories, sondages, bot), Sonnet pour le Business Analyser et les
 * documents qui en sortent. Une tâche absente de la liste va à Haiku.
 *
 * WHY (pause) : sans crédits, chaque appel serait refusé avant le repli. On
 * laisse donc Claude de côté une heure, puis on réessaie. Le retour se fait seul
 * quand les crédits du mois suivant arrivent.
 */

const Anthropic = require('@anthropic-ai/sdk');

const DEFAULT_SMALL_MODEL = 'claude-haiku-5-5';
const DEFAULT_BUSINESS_MODEL = 'claude-sonnet-5-6';
// Le chemin de la requête décide, et non le service facturé : plusieurs de ces
// routes ne sont pas facturées, ou le sont sous un nom partagé.
const BUSINESS_PATHS = new RegExp(`^/api/(${[
  'opportunities', 'projects', 'project-documents', 'project-chat', 'action-plans', 'financement',
  'skill-test', 'training', 'generate-letter', 'word-documents', 'ai/(re)?generate-document',
].join('|')})(/|$)`, 'i');
const DEFAULT_EFFORT = 'low';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// La réflexion de Claude compte dans `max_tokens` : même marge que pour GLM.
const THINKING_HEADROOM_TOKENS = 4000;
const DEFAULT_MAX_TOKENS = 16000;
const TIMEOUT_MS = 120000;
const PAUSE_MS = 60 * 60 * 1000;

// Dollars par million de tokens (entrée, sortie), tarif public vérifié le 01/01/2027 :
// https://platform.claude.com/docs/en/about-claude/pricing
// Haiku : tarif des demandes de moins de 100 000 tokens, les nôtres en font moins de 10 000.
// Un modèle absent de cette liste est enregistré sans coût.
const PRICES = { 'claude-haiku-5-5': [0.1, 0.5], 'claude-sonnet-5-6': [2, 10], 'claude-opus-5-6': [4, 20] };

const JSON_ONLY = 'Réponds uniquement avec un objet JSON valide, sans markdown ni commentaire.';

let pausedUntil = 0;

/** Réglages de Claude, ou null si sa clé n'est pas posée. La clé n'est jamais journalisée. */
function getClaudeConfig(env = process.env) {
  if (!env.ANTHROPIC_API_KEY) return null;
  const effort = String(env.AI_CLAUDE_EFFORT || '').toLowerCase();
  return {
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.AI_CLAUDE_MODEL || DEFAULT_SMALL_MODEL,
    businessModel: env.AI_CLAUDE_MODEL_BUSINESS || DEFAULT_BUSINESS_MODEL,
    effort: EFFORTS.includes(effort) ? effort : DEFAULT_EFFORT,
  };
}

/** Modèle de la demande en cours, d'après le chemin de la requête. */
function pickModel(config, path) {
  return BUSINESS_PATHS.test(path) ? config.businessModel : config.model;
}

function isClaudePaused(now = Date.now()) {
  return now < pausedUntil;
}

function resetClaudePause() {
  pausedUntil = 0;
}

/**
 * Vrai si l'erreur va se répéter à chaque appel : crédits épuisés, plafond de
 * dépense atteint ou clé refusée.
 * WHY (texte) : l'API renvoie le manque de crédits et le plafond de dépense avec
 * le même code 400 qu'une demande mal formée ; seul le message les distingue.
 */
function isLastingFailure(error) {
  if (!(error instanceof Anthropic.APIError)) return false;
  if ([401, 402, 403].includes(error.status)) return true;
  if (error.status === 429) return !error.headers?.get?.('retry-after');
  return error.status === 400 && /credit balance|spend(ing)? limit|usage limit/i.test(error.message);
}

/** Met Claude en pause si l'erreur est durable. Renvoie vrai dans ce cas. */
function pauseClaudeIfNeeded(error) {
  if (!isLastingFailure(error)) return false;
  pausedUntil = Date.now() + PAUSE_MS;
  return true;
}

/** Traduit une demande au format OpenAI. `temperature` est refusée par Claude : elle est ignorée. */
function toClaudeParams(params, model, effort) {
  const messages = (params.messages || []).filter((m) => typeof m.content !== 'string' || m.content.trim());
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content);
  if (params.response_format?.type === 'json_object') system.push(JSON_ONLY);
  const turns = messages.filter((m) => m.role !== 'system').map(({ role, content }) => ({ role, content }));
  // Un historique coupé peut commencer par une réponse : Claude exige une question d'abord.
  while (turns[0]?.role === 'assistant') turns.shift();

  const request = {
    model,
    max_tokens: params.max_tokens > 0 ? params.max_tokens + THINKING_HEADROOM_TOKENS : DEFAULT_MAX_TOKENS,
    output_config: { effort },
    messages: turns,
  };
  if (system.length) request.system = system.join('\n\n');
  return request;
}

/** Tokens et coût, sous les noms que lit services/ai-usage-log.js. */
function toUsage(usage, model) {
  const input = (usage?.input_tokens || 0) + (usage?.cache_read_input_tokens || 0) + (usage?.cache_creation_input_tokens || 0);
  const output = usage?.output_tokens || 0;
  const price = PRICES[model];
  return {
    prompt_tokens: input,
    completion_tokens: output,
    total_tokens: input + output,
    ...(price && { cost: (input * price[0] + output * price[1]) / 1e6 }),
  };
}

const finishReason = (stop) => (stop === 'max_tokens' ? 'length' : 'stop');

/** Une réponse refusée ou vide doit passer au fournisseur de repli. */
function unusable(stopReason, usage) {
  const error = new Error(stopReason === 'refusal' ? 'Claude a refusé la demande' : `Réponse vide de Claude (${stopReason})`);
  error.usage = usage;
  return error;
}

/** Garde le seul objet JSON : certains appelants le lisent sans le nettoyer. */
function onlyJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
}

/**
 * Client Claude, ou null si sa clé manque.
 * `modelFor(path)` donne le modèle à passer à `complete`.
 * `complete(params, model)` renvoie une réponse au format OpenAI, ou un flux de morceaux
 * au même format si `params.stream` est vrai.
 */
function createClaudeClient(options = {}, env = process.env) {
  const config = getClaudeConfig(env);
  if (!config) return null;
  // Pas de nouvel essai ici : le repli sur OpenRouter en tient lieu.
  const anthropic = new Anthropic({
    apiKey: config.apiKey,
    timeout: options.timeout || TIMEOUT_MS,
    maxRetries: 0,
    ...(options.fetch && { fetch: options.fetch }),
  });

  async function complete(params, model) {
    const request = toClaudeParams(params, model, config.effort);
    if (params.stream) return startStream(await anthropic.messages.create({ ...request, stream: true }), model);

    const message = await anthropic.messages.create(request);
    const usage = toUsage(message.usage, model);
    const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (message.stop_reason === 'refusal' || !text.trim()) throw unusable(message.stop_reason, usage);
    const content = params.response_format?.type === 'json_object' ? onlyJson(text) : text;
    return {
      id: message.id,
      model,
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finishReason(message.stop_reason) }],
      usage,
    };
  }

  return { modelFor: (path) => pickModel(config, path), complete };
}

/** Attend le premier texte avant de rendre le flux : jusque-là, le repli reste possible. */
async function startStream(events, model) {
  const chunks = toChunks(events, model);
  const first = await chunks.next();
  return (async function* () {
    yield first.value;
    yield* chunks;
  })();
}

async function* toChunks(events, model) {
  const usage = {};
  let stopReason = null;
  let hasText = false;
  for await (const event of events) {
    if (event.type === 'message_start') Object.assign(usage, event.message.usage);
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
      hasText = true;
      yield { choices: [{ index: 0, delta: { content: event.delta.text }, finish_reason: null }] };
    }
    if (event.type === 'message_delta') {
      stopReason = event.delta.stop_reason;
      usage.output_tokens = event.usage?.output_tokens ?? usage.output_tokens;
    }
  }
  const total = toUsage(usage, model);
  if (!hasText || stopReason === 'refusal') throw unusable(stopReason, total);
  yield { choices: [{ index: 0, delta: {}, finish_reason: finishReason(stopReason) }], usage: total };
}

module.exports = {
  PAUSE_MS,
  getClaudeConfig,
  createClaudeClient,
  isClaudePaused,
  pauseClaudeIfNeeded,
  resetClaudePause,
};
