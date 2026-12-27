/**
 * Accès de l'agent de veille (clé VEILLE_AGENT_KEY, en-tête X-Veille-Key ou X-Agent-Key).
 *
 * L'agent lit ce que suivent les clients, tient leurs critères de recherche et
 * signale les articles que la recherche automatique a manqués ou retenus à tort. Il ne voit ni nom
 * ni adresse, et n'écrit aucun message : le titre et le texte des notifications
 * sont fixés par le serveur. Des plafonds limitent les envois.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { supabase } = require('../supabase-config');
const { requireVeilleAgent } = require('../middleware/recap-agent');
const { SECTORS, ZONES, normalize } = require('../services/veille-matching');
const { activeSubscriberIds, announce, preview, ALERT_COLUMNS } = require('../services/veille-alerts');

const router = express.Router();
const HOUR = 60 * 60 * 1000;
const MAX_ADDED_PER_DAY = 10; // articles ajoutés par l'agent, par veille
const ARTICLE_COLUMNS = 'id, title, summary, summary_ai, category, source, media_name, published_at, created_at';

const term = z.string().trim().min(3).max(60);
const criteriaSchema = z.object({
  termes: z.array(term).max(40),
  exclusions: z.array(term).max(20).optional().default([]),
  essai: z.boolean().optional().default(false),
});
const articlesSchema = z.object({ articles: z.array(z.uuid()).min(1).max(5) });

const rejectSchema = z.object({ articles: z.array(z.uuid()).min(1).max(20) });

const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data || []; };
const handle = (action) => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    return await action(req, res);
  } catch (error) {
    console.error(`❌ Agent de veille ${req.method} ${req.path} :`, error.message);
    return res.status(500).json({ success: false, error: 'Service momentanément indisponible' });
  }
};
const invalid = (res, error) => res.status(400).json({ success: false, error: error.issues.map((issue) => `${issue.path.join('.')} : ${issue.message}`).join(' ; ') });

// Placée avant la vérification de la clé : freine aussi les essais de clés au hasard.
router.use(rateLimit({
  windowMs: HOUR, max: 600, standardHeaders: true, legacyHeaders: false,
  message: { success: false, error: 'Trop de demandes. Réessayez plus tard.' },
}));
router.use(requireVeilleAgent);

/** Veille active d'un client dont l'offre ou l'essai est en cours. */
async function findAlert(id) {
  if (!z.uuid().safeParse(id).success) return null;
  const [alert] = ok(await supabase.from('user_alerts').select(ALERT_COLUMNS).eq('id', id).eq('is_active', true));
  return alert && (await activeSubscriberIds({ supabase })).includes(alert.user_id) ? alert : null;
}
const notFound = (res) => res.status(404).json({ success: false, error: 'Veille introuvable, en pause ou terminée' });

const excerpt = (row) => String(row?.summary_ai || row?.summary || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

const recentMatches = async (alertIds, since) => (alertIds.length ? ok(await supabase.from('alert_matches')
  .select('alert_id, article_id, matching_type, matched_keywords, rejected_at, created_at, articles(title, category, summary, summary_ai)').in('alert_id', alertIds)
  .gt('created_at', new Date(Date.now() - since).toISOString()).order('created_at', { ascending: false }).limit(1000)) : []);

// GET /veilles?a_traiter=1 — ce que suivent les clients ; a_traiter : critères jamais revus
router.get('/veilles', handle(async (req, res) => {
  const userIds = await activeSubscriberIds({ supabase });
  let alerts = userIds.length ? ok(await supabase.from('user_alerts').select(ALERT_COLUMNS).eq('is_active', true).in('user_id', userIds)) : [];
  if (req.query.a_traiter === '1') alerts = alerts.filter((alert) => !alert.agent_reviewed_at);
  const matches = await recentMatches(alerts.map((alert) => alert.id), 7 * 24 * HOUR);
  res.json({
    success: true,
    veilles: alerts.map((alert) => {
      const own = matches.filter((match) => match.alert_id === alert.id && !match.rejected_at);
      return {
        id: alert.id,
        activites: (alert.categories || []).map((key) => SECTORS[key]?.label).filter(Boolean),
        activite_libre: alert.other_activity,
        mots_cles: alert.keywords,
        etendue: alert.scope,
        zone: ZONES[alert.zone]?.label || null,
        termes: alert.agent_terms,
        exclusions: alert.agent_exclusions,
        criteres_revus_le: alert.agent_reviewed_at,
        articles_retenus_7_jours: own.length,
        derniers_articles: own.slice(0, 20).map((match) => ({
          id: match.article_id, titre: match.articles?.title, rubrique: match.articles?.category, resume: excerpt(match.articles),
          retenu_pour: match.matched_keywords, ajoute_par_agent: match.matching_type === 'agent',
        })),
      };
    }),
  });
}));

// GET /articles?heures=2 — articles reçus récemment (48 h au plus)
router.get('/articles', handle(async (req, res) => {
  const hours = Math.min(Math.max(Number(req.query.heures) || 2, 1), 48);
  const rows = ok(await supabase.from('articles').select(ARTICLE_COLUMNS).eq('is_published', true)
    .gt('created_at', new Date(Date.now() - hours * HOUR).toISOString()).order('created_at', { ascending: false }).limit(500));
  res.json({
    success: true,
    articles: rows.map((row) => ({
      id: row.id, titre: row.title, rubrique: row.category, source: row.media_name || row.source, publie_le: row.published_at,
      resume: excerpt(row),
    })),
  });
}));

// PUT /veilles/:id/criteres — essai:true mesure sans enregistrer
router.put('/veilles/:id/criteres', handle(async (req, res) => {
  const parsed = criteriaSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  const alert = await findAlert(req.params.id);
  if (!alert) return notFound(res);
  const changes = { agent_terms: [...new Set(parsed.data.termes)], agent_exclusions: [...new Set(parsed.data.exclusions)] };
  const apercu = await preview({ ...alert, ...changes });
  if (!parsed.data.essai) {
    ok(await supabase.from('user_alerts').update({ ...changes, agent_reviewed_at: new Date().toISOString() }).eq('id', alert.id).select('id'));
  }
  return res.json({ success: true, enregistre: !parsed.data.essai, articles_7_jours: apercu.count, exemples: apercu.samples.map((item) => item.title) });
}));

// POST /veilles/:id/articles — articles manqués par la recherche automatique, à annoncer au client
router.post('/veilles/:id/articles', handle(async (req, res) => {
  const parsed = articlesSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  const alert = await findAlert(req.params.id);
  if (!alert) return notFound(res);

  const known = await recentMatches([alert.id], 72 * HOUR);
  const added = known.filter((match) => match.matching_type === 'agent' && Date.now() - Date.parse(match.created_at) < 24 * HOUR).length;
  const titles = new Set(known.map((match) => normalize(match.articles?.title)));
  const fresh = ok(await supabase.from('articles').select(ARTICLE_COLUMNS).in('id', parsed.data.articles).eq('is_published', true)
    .gt('created_at', new Date(Date.now() - 48 * HOUR).toISOString()))
    .filter(({ title }) => { const key = normalize(title); return !titles.has(key) && titles.add(key); })
    .slice(0, Math.max(0, MAX_ADDED_PER_DAY - added));

  const inserted = fresh.length ? ok(await supabase.from('alert_matches').upsert(fresh.map((article) => ({
    alert_id: alert.id, user_id: alert.user_id, article_id: article.id,
    matched_keywords: [alert.name], confidence_score: 90, matching_type: 'agent',
  })), { onConflict: 'alert_id,article_id', ignoreDuplicates: true }).select('article_id')) : [];
  const ids = new Set(inserted.map((row) => row.article_id));
  const list = fresh.filter((article) => ids.has(article.id));
  const notified = list.length ? await announce({ supabase, userId: alert.user_id, articles: list }) : false;
  return res.json({ success: true, retenus: list.length, ignores: parsed.data.articles.length - list.length, notification_recue: notified });
}));

// POST /veilles/:id/ecarter — articles retenus à tort : retirés de la liste et de l'e-mail du matin
router.post('/veilles/:id/ecarter', handle(async (req, res) => {
  const parsed = rejectSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  const alert = await findAlert(req.params.id);
  if (!alert) return notFound(res);
  const rows = ok(await supabase.from('alert_matches').update({ rejected_at: new Date().toISOString() })
    .eq('alert_id', alert.id).in('article_id', parsed.data.articles).is('rejected_at', null).select('article_id'));
  return res.json({ success: true, ecartes: rows.length });
}));

module.exports = router;
