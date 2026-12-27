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
// Le plus long titre vu en une semaine fait 256 caractères.
const MAX_HEADLINE = 300;
const MAX_ARTICLES_PER_RUN = 60;
const SEND_CONCURRENCY = 20;
const SUBSCRIPTION_PAGE_SIZE = 1000;
const NOTIFICATION_TTL_SECONDS = 4 * 60 * 60;
const DEFAULT_SITE_URL = 'https://gaboninsight.com';
// Marqueur du format « Declarative Web Push » (RFC 8030), lu par iOS 18.4 et plus.
const DECLARATIVE_WEB_PUSH = 8030;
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

/**
 * Titre entier quand celui du flux est coupé (« a célébré la naissanc... ») :
 * on va jusqu'à la fin de la phrase, lue dans le résumé reçu. Si le résumé ne
 * commence pas comme le titre, celui-ci reste tel quel.
 * Même règle que `completeTitle` dans frontend/src/lib/article-format.ts.
 */
function _completeTitle(article) {
  const title = String(article.title || '');
  const cut = title.match(/^([\s\S]*\S)\s*(?:…|\.{3})\s*$/);
  if (!cut) return title;
  const comparable = (value) => value.replace(/\s/g, ' ').replace(/[’‘]/g, "'");
  const start = cut[1].trim().replace(/\s+/g, ' ');
  const full = String(article.summary || '').trim().replace(/\s*\n\s*|\s{2,}/g, '\n');
  if (!comparable(full).startsWith(comparable(start))) return title;

  // Trois caractères avant le point : « M. » ou « S.E. » ne terminent pas une phrase.
  const sentenceEnd = /\n|[^\s.]{3}([.!?…]+)(?=\s|$)/g;
  sentenceEnd.lastIndex = Math.max(0, start.length - 3);
  let end = full.length;
  for (let match = sentenceEnd.exec(full); match; match = sentenceEnd.exec(full)) {
    end = match.index + (match[1] ? match[0].length : 0);
    if (end >= start.length) break;
    end = full.length;
  }
  return full.slice(0, end).replace(/([^.])\.$/, '$1');
}

function _normalize(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Adresse d'image en https. Un lien http est tenté en https : les navigateurs refusent le reste. */
function _httpsImage(url) {
  if (typeof url !== 'string') return null;
  const secure = url.trim().replace(/^http:\/\//i, 'https://');
  return secure.startsWith('https://') ? secure : null;
}

function _articleImage(article) {
  return _httpsImage(article.image_url) || _httpsImage((article.image_urls || [])[0]);
}

/**
 * Transforme les nouveaux articles en notifications : une par article jusqu'à
 * `maxIndividual`, une seule notification groupée au-delà. Les titres en double
 * ne comptent qu'une fois.
 *
 * WHY (titre de l'article dans le corps) : les téléphones coupent le titre d'une
 * notification après une ligne ou deux, mais laissent plusieurs lignes au corps.
 * Le média va donc en titre, et le titre de l'article, entier, dans le corps.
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
        title: category ? `${source} · ${category}` : source,
        body: articleHeadline(article),
        url: `/article/${article.id}/`,
        image: _articleImage(article),
        tag: `article-${article.id}`,
      };
    });
  }

  // Un seul titre, entier, et le clic ouvre cet article. Trois titres coupés
  // étaient illisibles, et le clic menait à l'accueil sans rien montrer.
  const lead = unique.filter(_articleImage).pop() || unique[unique.length - 1];
  return [{
    title: `${unique.length} nouvelles actualités`,
    body: `${_clip(_completeTitle(lead), MAX_HEADLINE)}\n+ ${unique.length - 1} autres dans l'application`,
    url: `/article/${lead.id}/`,
    image: _articleImage(lead),
    tag: 'articles-groupe',
  }];
}

/**
 * Message envoyé au navigateur. Les champs simples sont lus par notre service
 * worker (Android, ordinateur, anciens iPhone). Le bloc `notification` est lu
 * directement par iOS 18.4 et plus, qui ouvre lui-même `navigate` au clic, sans
 * passer par le service worker. `navigate` doit être une adresse complète.
 */
function toPayload(notification) {
  return JSON.stringify({
    ...notification,
    web_push: DECLARATIVE_WEB_PUSH,
    notification: {
      title: notification.title,
      body: notification.body,
      lang: 'fr',
      tag: notification.tag,
      navigate: new URL(notification.url, DEFAULT_SITE_URL).href,
    },
  });
}

/** Titre entier d'un article, pour le corps d'une notification. */
function articleHeadline(article) {
  return _clip(_completeTitle(article), MAX_HEADLINE);
}

/**
 * Enregistre (ou met à jour) l'abonnement d'un navigateur. `userId` rattache
 * l'appareil à un compte (null : appareil sans compte connecté) ; non fourni, le
 * rattachement existant ne change pas.
 */
async function saveSubscription({ supabase, subscription, userAgent = '', userId }) {
  const { error } = await supabase
    .from('push_subscriptions')
    .upsert({
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      user_agent: _clip(userAgent, 300),
      updated_at: new Date().toISOString(),
      ...(userId === undefined ? {} : { user_id: userId }),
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

/** Envoie `notifications` aux abonnements `rows` et supprime ceux qui ont expiré (404 ou 410). */
async function _deliver({ supabase, rows, notifications, config, send, stats }) {
  const options = {
    TTL: NOTIFICATION_TTL_SECONDS,
    urgency: 'normal',
    vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
  };
  const payloads = notifications.map(toPayload);
  const expired = [];
  stats.subscribers += rows.length;

  await _runLimited(rows.filter((row) => isAllowedEndpoint(row.endpoint)), SEND_CONCURRENCY, async (row) => {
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
    const { error } = await supabase.from('push_subscriptions').delete().in('endpoint', expired);
    if (!error) stats.removed += expired.length;
  }
}

/** Envoie des notifications aux seuls appareils d'un compte. */
async function sendToUser({ supabase, userId, notifications, config = getPushConfig(), send = webpush.sendNotification }) {
  const stats = { subscribers: 0, sent: 0, failed: 0, removed: 0 };
  if (!config.enabled || notifications.length === 0) return stats;
  const { data, error } = await supabase.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', userId);
  if (error) throw error;
  await _deliver({ supabase, rows: data || [], notifications, config, send, stats });
  return stats;
}

/**
 * Envoie les notifications à tous les abonnés. Un abonnement que le service de
 * notification déclare expiré (404 ou 410) est supprimé. `excludedUserIds` : comptes
 * qui ne reçoivent que leur veille.
 */
async function sendToAll({ supabase, notifications, config = getPushConfig(), send = webpush.sendNotification, excludedUserIds = [] }) {
  const stats = { subscribers: 0, sent: 0, failed: 0, removed: 0 };
  if (!config.enabled || notifications.length === 0) return stats;

  const excluded = new Set(excludedUserIds);

  for (let from = 0; ; from += SUBSCRIPTION_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth, user_id')
      .order('created_at', { ascending: true })
      .range(from, from + SUBSCRIPTION_PAGE_SIZE - 1);
    if (error) throw error;
    const page = data || [];
    await _deliver({ supabase, rows: page.filter((row) => !excluded.has(row.user_id)), notifications, config, send, stats });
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
  excludedUserIds = [],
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
    .select('id, title, summary, source, media_name, category, image_url, image_urls, url, created_at')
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
  const stats = await sendToAll({ supabase, notifications, config, send, excludedUserIds });
  return { articles: articles.length, notifications: notifications.length, ...stats };
}

module.exports = {
  getPushConfig,
  isAllowedEndpoint,
  buildNotifications,
  toPayload,
  saveSubscription,
  removeSubscription,
  sendToAll,
  sendToUser,
  articleHeadline,
  notifyNewArticles,
  MAX_INDIVIDUAL,
};
