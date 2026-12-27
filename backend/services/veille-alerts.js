/**
 * Veille : détection des articles, notification dans l'application et e-mail
 * récapitulatif du matin. Aucun envoi par WhatsApp.
 *
 *  - toutes les 5 minutes, `processAlerts` compare les articles des dernières
 *    24 heures aux veilles des abonnés. L'index unique (alert_id, article_id)
 *    garantit qu'un article n'est annoncé qu'une fois, même si deux passages se
 *    croisent. On relit 24 heures parce que la rubrique et le résumé d'un
 *    article arrivent parfois quelques minutes après lui ;
 *  - chaque matin, `sendMorningRecaps` envoie à chaque destinataire les articles
 *    retenus depuis son dernier récapitulatif.
 */
const { supabase: defaultSupabase } = require('../supabase-config');
const mailer = require('./mailer');
const push = require('./push-notifications');
const { professionalSubscribers } = require('./veille-included');
const { SECTORS, indexArticle, matchArticle, dedupeByTitle } = require('./veille-matching');

const SITE_URL = 'https://gaboninsight.com';
const HOUR = 60 * 60 * 1000;
const PUSH_TITLE = 'Alerte Gabon Insight';
// Au-delà, une seule notification annonce l'ensemble : le téléphone ne sonne pas dix fois.
const MAX_INDIVIDUAL_PUSH = 5;
// Un article plus ancien (veille modifiée, rubrique corrigée) rejoint la liste et l'e-mail, sans notification.
const PUSH_MAX_AGE_MS = 3 * HOUR;
const PUBLISHED_MAX_AGE_MS = 72 * HOUR;
const RECAP_HOUR = 7;
const RECAP_MAX_ARTICLES = 30;
const ARTICLE_COLUMNS = 'id, title, summary, summary_ai, category, keywords, source, media_name, published_at, created_at';

const ALERT_COLUMNS = 'id, user_id, name, keywords, categories, other_activity, scope, zone, agent_terms, agent_exclusions, agent_reviewed_at, created_at';

function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data || [];
}

async function readRecentArticles(supabase, since) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await supabase.from('articles').select(ARTICLE_COLUMNS)
      .eq('is_published', true).gt('created_at', since.toISOString())
      .order('created_at', { ascending: true }).range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/** Identifiants des clients dont la veille (payée, comprise dans l'abonnement ou à l'essai) est en cours. */
async function activeSubscriberIds({ supabase = defaultSupabase, now = new Date() } = {}) {
  const rows = check(await supabase.from('veille_subscriptions').select('user_id')
    .in('status', ['active', 'trial']).gt('current_period_end', now.toISOString()));
  const included = await professionalSubscribers({ supabase, now });
  return [...new Set([...rows.map((row) => row.user_id), ...included.keys()])];
}

/** Clients ayant au moins une veille active : ils ne reçoivent pas en plus les notifications générales. */
async function usersWithRunningAlerts({ supabase = defaultSupabase, now = new Date() } = {}) {
  const ids = await activeSubscriberIds({ supabase, now });
  if (!ids.length) return [];
  const rows = check(await supabase.from('user_alerts').select('user_id').eq('is_active', true).in('user_id', ids));
  return [...new Set(rows.map((row) => row.user_id))];
}

function buildPush(articles) {
  const toNotification = (article, extra = 0) => ({
    title: PUSH_TITLE,
    body: push.articleHeadline(article) + (extra ? `\n+ ${extra} autres articles dans votre veille` : ''),
    url: extra ? '/veille' : `/article/${article.id}/`,
    tag: extra ? 'veille-groupe' : `veille-${article.id}`,
  });
  if (articles.length <= MAX_INDIVIDUAL_PUSH) return articles.map((article) => toNotification(article));
  return [toNotification(articles[articles.length - 1], articles.length - 1)];
}

/** Prévient un client : notification sur ses appareils et cloche du site. Vrai si un appareil l'a reçue. */
async function announce({ supabase, userId, articles, sendToUser = push.sendToUser }) {
  const notifications = buildPush(articles);
  const result = await sendToUser({ supabase, userId, notifications });
  // Cloche du site : même contenu, pour qui n'a pas activé les notifications.
  check(await supabase.from('notifications').insert(notifications.map(({ title, body, url }) => ({
    user_id: userId, type: 'alert_match', category: 'veille', priority: 'normal',
    title, message: body, action_url: url, action_label: 'Lire',
  }))).select('id'));
  return result.sent > 0;
}

let running = false;
async function processAlerts({ supabase = defaultSupabase, now = new Date(), sendToUser = push.sendToUser } = {}) {
  if (running) return { skipped: 'passage précédent en cours' };
  running = true;
  try {
    const stats = { alerts: 0, articles: 0, matches: 0, notified: 0 };
    const userIds = await activeSubscriberIds({ supabase, now });
    if (!userIds.length) return stats;
    const alerts = check(await supabase.from('user_alerts')
      .select(ALERT_COLUMNS).eq('is_active', true).in('user_id', userIds));
    if (!alerts.length) return stats;
    stats.alerts = alerts.length;

    const articles = dedupeByTitle(await readRecentArticles(supabase, new Date(now - 24 * HOUR)))
      .filter((article) => !article.published_at || now - Date.parse(article.published_at) < PUBLISHED_MAX_AGE_MS);
    const indexed = articles.map(indexArticle);
    const byId = new Map(articles.map((article) => [article.id, article]));
    stats.articles = articles.length;

    const fresh = new Map(); // client → articles à annoncer
    for (const alert of alerts) {
      const rows = indexed.flatMap((item) => {
        const result = matchArticle(item, alert);
        return result ? [{
          alert_id: alert.id, user_id: alert.user_id, article_id: item.article.id,
          matched_keywords: result.matched, confidence_score: result.score, matching_type: 'keyword',
        }] : [];
      });
      if (!rows.length) continue;
      const inserted = check(await supabase.from('alert_matches')
        .upsert(rows, { onConflict: 'alert_id,article_id', ignoreDuplicates: true }).select('article_id'));
      stats.matches += inserted.length;
      const since = Math.max(Date.parse(alert.created_at), now - PUSH_MAX_AGE_MS);
      for (const { article_id: id } of inserted) {
        if (Date.parse(byId.get(id).created_at) < since) continue;
        if (!fresh.has(alert.user_id)) fresh.set(alert.user_id, new Map());
        fresh.get(alert.user_id).set(id, byId.get(id));
      }
    }

    for (const [userId, found] of fresh) {
      const list = [...found.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
      try {
        if (await announce({ supabase, userId, articles: list, sendToUser })) stats.notified += 1;
      } catch (error) {
        console.error('❌ Veille, notification :', error.message);
      }
    }
    return stats;
  } finally {
    running = false;
  }
}

// ---------- Aperçu avant inscription ----------
let previewCache = { at: 0, items: null };
/** Combien d'articles cette veille aurait retenus ces sept derniers jours ? */
async function preview(alert, { supabase = defaultSupabase, now = Date.now() } = {}) {
  if (!previewCache.items || now - previewCache.at > HOUR / 4) {
    const articles = dedupeByTitle(await readRecentArticles(supabase, new Date(now - 7 * 24 * HOUR)));
    previewCache = { at: now, items: articles.map(indexArticle) };
  }
  const found = previewCache.items.filter((item) => matchArticle(item, alert)).map((item) => item.article).reverse();
  return {
    count: found.length,
    perDay: Math.round((found.length / 7) * 10) / 10,
    samples: found.slice(0, 5).map(({ id, title, media_name: media, source, created_at: date }) => ({ id, title, media: media || source, date })),
  };
}

// ---------- E-mail du matin ----------
const mediaOf = ({ media_name: media, source }) => [media, source].find((name) => name && !/inconnue/i.test(name)) || 'Gabon Insight';

function buildRecapEmail({ groups, total, recipientId, date }) {
  const esc = mailer.escapeHtml;
  const day = date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Libreville' });
  const plural = total > 1 ? 's' : '';
  const unsubscribe = `${SITE_URL}/veille-alertes/desinscription?id=${recipientId}`;
  const shown = groups.reduce((sum, group) => sum + group.articles.length, 0);

  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px">
<tr><td style="padding:24px 24px 8px"><p style="margin:0;color:#ea580c;font-weight:bold;font-size:14px">Gabon Insight · Votre veille</p>
<h1 style="margin:6px 0 0;font-size:22px">${total} article${plural} pour vous</h1><p style="margin:4px 0 0;color:#71717a;font-size:14px">${esc(day)}</p></td></tr>
${groups.map((group) => `<tr><td style="padding:16px 24px 0"><h2 style="margin:0 0 4px;font-size:16px;border-bottom:2px solid #fdba74;padding-bottom:6px">${esc(group.name)}</h2>
${group.articles.map((article) => `<div style="padding:12px 0;border-bottom:1px solid #f4f4f5"><a href="${SITE_URL}/article/${esc(article.id)}/" style="color:#18181b;font-weight:bold;font-size:15px;line-height:1.4;text-decoration:none">${esc(article.title)}</a>
<p style="margin:4px 0 0;color:#71717a;font-size:12px">${esc(mediaOf(article))}</p>
${article.excerpt ? `<p style="margin:6px 0 0;color:#3f3f46;font-size:14px;line-height:1.5">${esc(article.excerpt)}</p>` : ''}</div>`).join('')}</td></tr>`).join('')}
<tr><td style="padding:24px" align="center"><a href="${SITE_URL}/veille" style="display:inline-block;background:#ea580c;color:#fff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:8px">${shown < total ? `Voir les ${total} articles` : 'Ouvrir ma veille'}</a></td></tr>
<tr><td style="padding:0 24px 24px;color:#a1a1aa;font-size:12px;line-height:1.5">Vous recevez cet e-mail chaque matin parce que cette adresse suit une veille Gabon Insight. <a href="${unsubscribe}" style="color:#71717a">Ne plus recevoir ce récapitulatif</a></td></tr>
</table></td></tr></table></body></html>`;

  const text = [`Votre veille du ${day} : ${total} article${plural}`, '',
    ...groups.flatMap((group) => [`== ${group.name} ==`, ...group.articles.map((article) => `- ${article.title}\n  ${SITE_URL}/article/${article.id}/`), '']),
    `Ma veille : ${SITE_URL}/veille`, `Ne plus recevoir ce récapitulatif : ${unsubscribe}`].join('\n');

  return { subject: `Votre veille Gabon Insight : ${total} article${plural}`, html, text, unsubscribe };
}

function excerptOf({ summary_ai: ai, summary }) {
  const clean = String(ai || summary || '').replace(/<[^>]*>/g, ' ').replace(/[*#_`]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > 180 ? `${clean.slice(0, clean.lastIndexOf(' ', 180))}…` : clean;
}

/**
 * Envoie les récapitulatifs dus. Relancé chaque heure de la matinée : un envoi
 * qui échoue est repris, un envoi réussi n'est jamais répété.
 */
async function sendMorningRecaps({ supabase = defaultSupabase, now = new Date(), send = mailer.send, configured = mailer.isConfigured() } = {}) {
  if (!configured) return { skipped: 'e-mails non configurés' };
  const stats = { sent: 0, empty: 0, failed: 0 };
  const due = new Date(now);
  due.setUTCHours(RECAP_HOUR - 1, 0, 0, 0); // 7 h à Libreville (UTC+1)
  if (now < due) return stats;

  const userIds = await activeSubscriberIds({ supabase, now });
  if (!userIds.length) return stats;
  const recipients = check(await supabase.from('veille_recap_recipients').select('id, user_id, email, last_recap_at')
    .in('user_id', userIds).is('unsubscribed_at', null)
    .or(`last_recap_at.is.null,last_recap_at.lt.${due.toISOString()}`));

  for (const recipient of recipients) {
    const previous = recipient.last_recap_at;
    const restore = () => supabase.from('veille_recap_recipients').update({ last_recap_at: previous }).eq('id', recipient.id);
    let claimed = false;
    try {
      // Réservation : seul le passage qui change la date envoie.
      let claim = supabase.from('veille_recap_recipients').update({ last_recap_at: now.toISOString() }).eq('id', recipient.id);
      claim = previous ? claim.eq('last_recap_at', previous) : claim.is('last_recap_at', null);
      if (!check(await claim.select('id')).length) continue;
      claimed = true;

      const since = new Date(Math.max(previous ? Date.parse(previous) : now - 24 * HOUR, now - 48 * HOUR));
      const matches = check(await supabase.from('alert_matches')
        .select('created_at, user_alerts!inner(name), articles!inner(id, title, summary, summary_ai, source, media_name)')
        .eq('user_id', recipient.user_id).is('rejected_at', null).gt('created_at', since.toISOString())
        .order('created_at', { ascending: false }).limit(300));

      const seen = new Set();
      const groups = new Map();
      for (const { articles: article, user_alerts: alert } of matches) {
        if (seen.has(article.id)) continue;
        seen.add(article.id);
        if (seen.size > RECAP_MAX_ARTICLES) continue;
        if (!groups.has(alert.name)) groups.set(alert.name, { name: alert.name, articles: [] });
        groups.get(alert.name).articles.push({ ...article, excerpt: excerptOf(article) });
      }
      if (!seen.size) { stats.empty += 1; continue; }

      const { unsubscribe, ...email } = buildRecapEmail({ groups: [...groups.values()], total: seen.size, recipientId: recipient.id, date: now });
      await send({
        to: recipient.email, ...email,
        headers: { 'List-Unsubscribe': `<${unsubscribe}>` },
        idempotencyKey: `veille-recap/${recipient.id}/${due.toISOString().slice(0, 10)}`,
      });
      stats.sent += 1;
    } catch (error) {
      stats.failed += 1;
      console.error('❌ Récapitulatif de veille non envoyé, nouvel essai dans une heure :', error.message);
      if (claimed) await restore();
    }
  }
  return stats;
}

/** Nom par défaut d'une veille, à partir de ce qu'elle suit. */
function defaultName({ keywords = [], categories = [], other_activity: other }) {
  const parts = [...categories.map((key) => SECTORS[key]?.label), other, ...keywords].filter(Boolean);
  return (parts.slice(0, 3).join(', ') + (parts.length > 3 ? '…' : '')).slice(0, 200) || 'Ma veille';
}

module.exports = {
  processAlerts, preview, sendMorningRecaps, buildPush, buildRecapEmail,
  activeSubscriberIds, usersWithRunningAlerts, defaultName, announce, PUSH_TITLE, ALERT_COLUMNS,
};
