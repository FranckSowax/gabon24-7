/**
 * Fournisseur des appels d'IA texte (analyses, résumés, assistants).
 *
 * Si ANTHROPIC_API_KEY est posée, Claude répond d'abord (services/claude-provider.js),
 * payé par les crédits API de l'abonnement Claude. Dès qu'il ne peut pas répondre
 * (crédits épuisés, panne, refus), la même demande repart sur OpenRouter.
 *
 * Sinon, tous les appels passent par OpenRouter, avec GLM 5.3 Flash de Z.ai.
 * Les fichiers appelants gardent leur code : ils reçoivent un client au format
 * OpenAI, et ce module ajuste chaque demande pour le fournisseur réel.
 *
 * WHY (repli) : tant que OPENROUTER_API_KEY n'est pas posée sur le serveur,
 * le module continue d'utiliser OPENAI_API_KEY comme avant. La bascule se fait
 * donc en posant la clé, sans coupure au déploiement.
 *
 * WHY (raisonnement) : sur GLM 5.3 Flash le raisonnement est obligatoire et
 * compte dans `max_tokens`. Un appel qui demande 10 jetons (une catégorie, un
 * oui/non) reviendrait vide. On demande donc l'effort le plus bas et on ajoute
 * une marge fixe à `max_tokens`.
 *
 * Non concernés : la génération d'images (services/projectIllustration.js) et la
 * recherche web, qui ne sont pas des appels de texte.
 *
 * @example
 *   const { createAiClient } = require('./services/ai-provider');
 *   const ai = createAiClient({ timeout: 60000 });
 *   const completion = await ai.chat.completions.create({ messages, max_tokens: 200 });
 */

const OpenAI = require('openai');
const { recordAiUsage, currentPath, currentService } = require('./ai-usage-log');
const { createClaudeClient, isClaudePaused, pauseClaudeIfNeeded } = require('./claude-provider');

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_OPENROUTER_MODEL = 'z-ai/glm-5.3-flash';
const LEGACY_OPENAI_MODEL = 'gpt-4.1-mini';
const DEFAULT_REASONING_EFFORT = 'low';
const REASONING_EFFORTS = ['low', 'high', 'max'];
const REASONING_HEADROOM_TOKENS = 4000;

// Services rédigés par un autre modèle que le modèle général (essai comparatif du
// 27 décembre 2026). AI_MODEL_CV ou AI_MODEL_BUSINESS_PLAN le remplace ;
// la valeur « general » revient au modèle général.
const SERVICE_MODELS = { cv: 'anthropic/claude-sonnet-5.6', business_plan: 'openai/gpt-6-luna' };
// Sans plafond, OpenRouter réserve le maximum du modèle et peut refuser l'appel
// quand le solde est bas. Un CV ou une section en utilise moins de 6 000.
const SERVICE_MAX_TOKENS = 12000;

// En-têtes d'identification demandés par OpenRouter (facultatifs, non secrets).
const OPENROUTER_HEADERS = { 'HTTP-Referer': 'https://gaboninsight.com', 'X-Title': 'Gabon Insight' };

/**
 * Fournisseur actif d'après l'environnement, ou null si aucune clé n'est posée.
 * La clé n'est jamais journalisée.
 */
function getAiProvider(env = process.env) {
  if (env.OPENROUTER_API_KEY) {
    const effort = String(env.AI_REASONING_EFFORT || '').toLowerCase();
    return {
      name: 'openrouter',
      apiKey: env.OPENROUTER_API_KEY,
      baseURL: OPENROUTER_BASE_URL,
      model: env.AI_MODEL || DEFAULT_OPENROUTER_MODEL,
      reasoningEffort: REASONING_EFFORTS.includes(effort) ? effort : DEFAULT_REASONING_EFFORT,
      headers: OPENROUTER_HEADERS,
    };
  }
  if (env.OPENAI_API_KEY) {
    return { name: 'openai', apiKey: env.OPENAI_API_KEY, baseURL: undefined, model: LEGACY_OPENAI_MODEL, headers: {} };
  }
  return null;
}

/** Vrai si un fournisseur d'IA texte est configuré. */
function isAiConfigured(env = process.env) {
  return getAiProvider(env) !== null;
}

/** Nom du modèle réellement utilisé (pour les journaux et les enregistrements). */
function getAiModel(env = process.env) {
  const provider = getAiProvider(env);
  return provider ? provider.model : null;
}

/** Modèle propre au service en cours, ou null s'il utilise le modèle général. */
function getServiceModel(service, env = process.env) {
  if (!Object.hasOwn(SERVICE_MODELS, service)) return null;
  const chosen = env[`AI_MODEL_${service.toUpperCase()}`] || SERVICE_MODELS[service];
  return chosen === 'general' ? null : chosen;
}

/**
 * Ajuste une demande au format OpenAI pour le fournisseur actif.
 * Avec OpenRouter : le modèle est toujours celui configuré (les anciens noms
 * « gpt-… » laissés dans le code sont ignorés), l'effort de raisonnement est
 * fixé et `max_tokens` reçoit la marge de raisonnement.
 */
function adaptChatParams(params, provider) {
  const input = params || {};
  if (!provider || provider.name !== 'openrouter') {
    return { ...input, model: input.model || (provider ? provider.model : LEGACY_OPENAI_MODEL) };
  }
  const adapted = { ...input, model: provider.model, reasoning: { effort: provider.reasoningEffort } };
  if (Number.isFinite(input.max_tokens) && input.max_tokens > 0) {
    adapted.max_tokens = input.max_tokens + REASONING_HEADROOM_TOKENS;
  }
  return adapted;
}

/**
 * Client au format OpenAI branché sur le fournisseur actif, ou null si aucun
 * n'est configuré. Les options (timeout, maxRetries) sont celles du SDK.
 */
function createAiClient(options = {}, env = process.env) {
  const provider = getAiProvider(env);
  if (!provider) return null;

  const client = new OpenAI({
    ...options,
    apiKey: provider.apiKey,
    baseURL: provider.baseURL,
    defaultHeaders: { ...provider.headers, ...(options.defaultHeaders || {}) },
  });
  const claude = createClaudeClient(options, env);
  const create = client.chat.completions.create.bind(client.chat.completions);
  client.chat.completions.create = async (params, requestOptions) => {
    if (claude && !isClaudePaused()) {
      try {
        const model = claude.modelFor(currentPath());
        return await track({ model, stream: params?.stream }, () => claude.complete(params || {}, model));
      } catch (error) {
        const paused = pauseClaudeIfNeeded(error);
        console.warn(`⚠️ Claude indisponible${paused ? ', mis en pause une heure' : ''}, repli sur ${provider.name} :`, error.message);
      }
    }
    const model = provider.name === 'openrouter' ? getServiceModel(currentService(), env) : null;
    if (model && model !== provider.model) {
      try {
        return await send(adaptChatParams({ max_tokens: SERVICE_MAX_TOKENS, ...params }, { ...provider, model }), requestOptions);
      } catch (error) {
        console.warn(`⚠️ ${model} indisponible, repli sur ${provider.model} :`, error.message);
      }
    }
    return send(adaptChatParams(params, provider), requestOptions);
  };
  function send(adapted, requestOptions) {
    return track(adapted, () => create(adapted, requestOptions));
  }
  return client;
}

/** Lance un appel et enregistre ses tokens, son coût et sa durée, même en cas d'échec. */
async function track({ model, stream }, call) {
  const startedAt = Date.now();
  const record = (details) => { recordAiUsage({ model, durationMs: Date.now() - startedAt, ...details }); };
  try {
    const result = await call();
    if (stream) return recordStream(result, record);
    record({ usage: result?.usage });
    return result;
  } catch (error) {
    record({ error, usage: error.usage });
    throw error;
  }
}

/** En flux, le coût n'arrive qu'avec le dernier morceau. */
async function* recordStream(stream, record) {
  let usage;
  let error;
  try {
    for await (const chunk of stream) {
      if (chunk?.usage) usage = chunk.usage;
      yield chunk;
    }
  } catch (e) {
    error = e;
    throw e;
  } finally {
    record({ usage: usage || error?.usage, error });
  }
}

/**
 * Appel direct, pour le code qui n'a pas besoin de garder un client.
 * Lève une erreur si aucun fournisseur n'est configuré.
 */
async function chatCompletion(params, options = {}, env = process.env) {
  const client = createAiClient(options, env);
  if (!client) throw new Error('Service IA non configuré');
  return client.chat.completions.create(params);
}

module.exports = {
  getAiProvider,
  isAiConfigured,
  getAiModel,
  getServiceModel,
  adaptChatParams,
  createAiClient,
  chatCompletion,
  DEFAULT_OPENROUTER_MODEL,
  LEGACY_OPENAI_MODEL,
  REASONING_HEADROOM_TOKENS,
};
