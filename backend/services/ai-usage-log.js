/**
 * Relevé du coût réel des appels d'IA, dans la table `ai_usage_logs`.
 *
 * OpenRouter renvoie dans chaque réponse les tokens et le montant facturé
 * (`usage.cost`, en dollars). Pour Claude en direct, services/claude-provider.js le
 * calcule au tarif public. On les enregistre avec le service à l'origine de
 * l'appel :
 *  - requête payante : la clé tarifaire posée par middleware/bill.js ;
 *  - autre requête HTTP : la méthode et le chemin, sans identifiants ;
 *  - tâche automatique : le nom passé à `withAiService`, sinon « automatique ».
 *
 * Colonnes : service_name = service, function_name = modèle. Aucun contenu
 * (demande ou réponse) n'est enregistré. L'écriture est faite en arrière-plan
 * et n'échoue jamais côté client. AI_USAGE_LOG=off la désactive.
 */
const { AsyncLocalStorage } = require('node:async_hooks');

const context = new AsyncLocalStorage();
const PAGE = 1000;
const MAX_ROWS = 50000;

/** Middleware Express : rattache les appels d'IA à la requête en cours. */
function trackAiRequest(req, res, next) {
  context.run({ req }, next);
}

/** Nomme les appels d'IA faits par une tâche automatique. */
function withAiService(service, task) {
  return context.run({ service }, task);
}

/** Précise le service payant de la requête en cours. */
function setAiService(service) {
  const store = context.getStore();
  if (store) store.service = service;
}

/** Chemin de la requête en cours, ou une chaîne vide hors requête. */
function currentPath() {
  const req = context.getStore()?.req;
  return String(req?.originalUrl || req?.url || '').split('?')[0];
}

function currentService() {
  const store = context.getStore();
  if (store?.service) return store.service;
  if (!store?.req) return 'automatique';
  const path = currentPath()
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id').replace(/\/\d+(?=\/|$)/g, '/:id');
  return `${store.req.method} ${path}`.slice(0, 100);
}

const count = (value) => (Number.isFinite(value) ? Math.round(value) : 0);

/** Enregistre un appel. Ne lève jamais et n'est pas attendu par l'appelant. */
async function recordAiUsage({ model, usage, durationMs, error }) {
  if (process.env.AI_USAGE_LOG === 'off') return;
  try {
    const row = {
      user_id: context.getStore()?.req?.user?.id || null,
      service_name: currentService(),
      function_name: String(model || 'inconnu').slice(0, 100),
      tokens_input: count(usage?.prompt_tokens ?? usage?.input_tokens),
      tokens_output: count(usage?.completion_tokens ?? usage?.output_tokens),
      cost_usd: Number.isFinite(usage?.cost) ? usage.cost : null,
      success: !error,
      error_message: error ? String(error.message || error).slice(0, 300) : null,
      duration_ms: count(durationMs),
    };
    const { supabase } = require('../supabase-config');
    const { error: dbError } = await supabase.from('ai_usage_logs').insert(row);
    if (dbError) throw new Error(dbError.message);
  } catch (e) {
    console.warn('⚠️ Coût IA non enregistré :', e.message);
  }
}

/** Coût par service sur les derniers jours, du plus cher au moins cher. */
async function summarizeAiUsage(supabase, days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const services = new Map();
  let read = 0;
  let truncated = false;
  for (;;) {
    const { data, error } = await supabase.from('ai_usage_logs')
      .select('service_name, function_name, tokens_input, tokens_output, cost_usd, success')
      .gte('created_at', since).order('created_at', { ascending: false }).order('id')
      .range(read, read + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data || []) {
      const s = services.get(r.service_name) || { service: r.service_name, models: new Set(), calls: 0, failed: 0, unpriced: 0, tokens_input: 0, tokens_output: 0, cost_usd: 0 };
      s.models.add(r.function_name);
      s.calls += 1;
      if (!r.success) s.failed += 1;
      else if (r.cost_usd === null) s.unpriced += 1;
      s.tokens_input += r.tokens_input || 0;
      s.tokens_output += r.tokens_output || 0;
      s.cost_usd += Number(r.cost_usd) || 0;
      services.set(r.service_name, s);
    }
    read += data?.length || 0;
    if (!data || data.length < PAGE) break;
    if (read >= MAX_ROWS) { truncated = true; break; }
  }
  const list = [...services.values()].map((s) => ({ ...s, models: [...s.models] })).sort((a, b) => b.cost_usd - a.cost_usd);
  return { days, truncated, calls: read, cost_usd: list.reduce((sum, s) => sum + s.cost_usd, 0), services: list };
}

module.exports = { currentPath, currentService, trackAiRequest, withAiService, setAiService, recordAiUsage, summarizeAiUsage };
