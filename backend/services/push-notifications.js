/**
 * Notifications push (Web Push) : abonnements des navigateurs et envoi d'une
 * notification à chaque nouvelle actualité.
 *
 * Fonctionnement :
 *  - le site abonne le navigateur (ou l'app installée) et envoie l'abonnement
 *    à POST /api/push/subscribe ;
 *  - toutes les 5 minutes, `notifyNewArticles` prend les articles créés depuis
 *    son dernier passage et les envoie à tous les abonnés.
 *
 * WHY (regroupement) : il arrive plus de 250 articles par jour, souvent par
 * paquets. Jusqu'à MAX_INDIVIDUAL articles nouveaux, chacun a sa notification ;
 * au-delà, ils sont annoncés ensemble (« 6 nouvelles actualités »), sinon le
 * téléphone sonnerait dix fois d'affilée et l'utilisateur couperait tout.
 *
 * WHY (curseur en base) : le dernier passage est mémorisé dans `push_state` et
 * réservé par une mise à jour conditionnelle. Un redémarrage ou une seconde
 * instance du serveur ne renvoient donc jamais deux fois le même article.
 *
 * Désactivé tant que VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY ne sont pas posées.
 *
 * @example
 *   const { notifyNewArticles } = require('./services/push-notifications');
 *   const stats = await notifyNewArticles();
 */

const webpush = require('web-push');

const CURSOR_KEY = 'articles_cursor';
const MAX_INDIVIDUAL = 3;
const MAX_ARTICLES_PER_RUN = 60;
const SEND_CONCURRENCY = 20;
const SUBSCRIPTION_PAGE_SIZE = 1000;
const NOTIFICATION_TTL_SECONDS = 4 * 60 * 60;
const DEFAULT_SITE_URL = 'https://gaboninsight.com';
const GENERIC_CATEGORIES = new Set(['', 'actualites', 'actualite', 'general']);

// Services de notification des navigateurs. Le serveur n'envoie qu'à ces hôtes :
// sans cette liste, un faux abonnement lui ferait appeler n'importe quelle adresse.
const ALLOWED_ENDPOINT_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

function getPushConfig(env = process.env) {
  const publicKey = (env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY || '').trim();
  return {
    enabled: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject: (env.VAPID_SUBJECT || DEFAULT_SITE_URL).trim(),
    includeFacebook: env.PUSH_INCLUDE_FACEBOOK === 'true',
  };
}

/** Vrai si l'adresse est celle d'un service de notification connu, en https. */
function isAllowedEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && ALLOWED_ENDPOINT_HOSTS.some((pattern) => pattern.test(url.hostname));
  } catch {
    return false;
  }
}

function _clip(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function _normalize(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function _httpsOrNull(url) {
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}

/**
 * Transforme les nouveaux articles en notifications : une par article jusqu'à
 * `maxIndividual`, une seule notification groupée au-delà. Les titres en double
 * ne comptent qu'une fois.
 */
function buildNotifications(articles, { maxIndividual = MAX_INDIVIDUAL } = {}) {
  const seen = new Set();
  const unique = (articles || []).filter((article) => {
    const key = _normalize(article && article.title);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length === 0) return [];

  if (unique.length <= maxIndividual) {
    return unique.map((article) => {
      const source = _clip(article.media_name || article.source || 'Gabon Insight', 40);
      const category = GENERIC_CATEGORIES.has(_normalize(article.category)) ? '' : _clip(article.category, 30);
      return {
        title: _clip(article.title, 110),
        body: category ? `${source} · ${category}` : source,
        url: `/article/${article.id}/`,
        image: _httpsOrNull(article.image_url) || _httpsOrNull((article.image_urls || [])[0]),
        tag: `article-${article.id}`,
      };
    });
  }

  return [{
    title: `${unique.length} nouvelles actualités`,
    body: unique.slice(0, 3).map((article) => _clip(article.title, 70)).join(' • '),
    url: '/?source=push',
    image: null,
    tag: 'articles-groupe',
  }];
}

/** Enregistre (ou met à jour) l'abonnement d'un navigateur. */
async function saveSubscription({ supabase, subscription, userAgent = '' }) {
  const { error } = await supabase
    .from('push_subscriptions')
    .upsert({
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      user_agent: _clip(userAgent, 300),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'endpoint' });
  if (error) throw error;
}

async function removeSubscription({ supabase, endpoint }) {
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) throw error;
}

async function _runLimited(items, limit, task) {
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Envoie les notifications à tous les abonnés. Un abonnement que le service de
 * notification déclare expiré (404 ou 410) est supprimé.
 */
async function sendToAll({ supabase, notifications, config = getPushConfig(), send = webpush.sendNotification }) {
  const stats = { subscribers: 0, sent: 0, failed: 0, removed: 0 };
  if (!config.enabled || notifications.length === 0) return stats;

  const options = {
    TTL: NOTIFICATION_TTL_SECONDS,
    urgency: 'normal',
    vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
  };
  const payloads = notifications.map((notification) => JSON.stringify(notification));

  for (let from = 0; ; from += SUBSCRIPTION_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .order('created_at', { ascending: true })
      .range(from, from + SUBSCRIPTION_PAGE_SIZE - 1);
    if (error) throw error;
    const page = data || [];
    stats.subscribers += page.length;
    const expired = [];

    await _runLimited(page.filter((row) => isAllowedEndpoint(row.endpoint)), SEND_CONCURRENCY, async (row) => {
      const target = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
      for (const payload of payloads) {
        try {
          await send(target, payload, options);
          stats.sent += 1;
        } catch (error) {
          if (error && (error.statusCode === 404 || error.statusCode === 410)) {
            expired.push(row.endpoint);
            return;
          }
          stats.failed += 1;
        }
      }
    });

    if (expired.length > 0) {
      const { error: deleteError } = await supabase.from('push_subscriptions').delete().in('endpoint', expired);
      if (!deleteError) stats.removed += expired.length;
    }
    if (page.length < SUBSCRIPTION_PAGE_SIZE) break;
  }
  return stats;
}

/**
 * Annonce aux abonnés les articles créés depuis le dernier passage.
 * Au tout premier passage, mémorise seulement l'instant présent : les articles
 * déjà en base ne sont pas envoyés.
 */
async function notifyNewArticles({
  supabase = require('../supabase-config').supabase,
  config = getPushConfig(),
  send = webpush.sendNotification,
  now = new Date(),
} = {}) {
  if (!config.enabled) return { skipped: 'non configuré' };

  const { data: state, error: stateError } = await supabase
    .from('push_state').select('value').eq('key', CURSOR_KEY).maybeSingle();
  if (stateError) throw stateError;

  if (!state) {
    const { error } = await supabase.from('push_state').insert({ key: CURSOR_KEY, value: now.toISOString() });
    if (error) throw error;
    return { initialized: true, articles: 0 };
  }

  let query = supabase
    .from('articles')
    .select('id, title, source, media_name, category, image_url, image_urls, url, created_at')
    .eq('is_published', true)
    .gt('created_at', state.value);
  if (!config.includeFacebook) query = query.not('url', 'ilike', '%facebook.com%');
  const { data: articles, error: articlesError } = await query
    .order('created_at', { ascending: true })
    .limit(MAX_ARTICLES_PER_RUN);
  if (articlesError) throw articlesError;
  if (!articles || articles.length === 0) return { articles: 0 };

  // Réservation : seul le passage qui avance le curseur envoie.
  const nextCursor = articles[articles.length - 1].created_at;
  const { data: claimed, error: claimError } = await supabase
    .from('push_state')
    .update({ value: nextCursor, updated_at: now.toISOString() })
    .eq('key', CURSOR_KEY)
    .eq('value', state.value)
    .select('key');
  if (claimError) throw claimError;
  if (!claimed || claimed.length === 0) return { skipped: 'déjà traité par un autre passage' };

  const notifications = buildNotifications(articles);
  const stats = await sendToAll({ supabase, notifications, config, send });
  return { articles: articles.length, notifications: notifications.length, ...stats };
}

module.exports = {
  getPushConfig,
  isAllowedEndpoint,
  buildNotifications,
  saveSubscription,
  removeSubscription,
  sendToAll,
  notifyNewArticles,
  MAX_INDIVIDUAL,
};
