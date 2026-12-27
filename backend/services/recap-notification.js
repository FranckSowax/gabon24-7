/**
 * Notification quotidienne de la vidéo du jour, à 8 h (heure de Libreville).
 *
 * Seule une édition approuvée est annoncée : l'agent la dépose avec le champ
 * `approuvee=oui`, et `markRecapReady` la retient. Un récap déposé sans cet
 * accord reste visible dans l'application, mais ne fait sonner aucun téléphone.
 *
 * WHY (un passage toutes les 5 minutes, de 8 h à 20 h) : l'accord arrive parfois
 * après 8 h. La notification part alors dès la mise en ligne, au lieu d'être
 * perdue ou d'annoncer la vidéo de la veille. Après 20 h, elle attendrait la nuit :
 * on ne l'envoie plus.
 *
 * WHY (jour réservé en base) : une seule notification par jour, même si la
 * vidéo est corrigée et redéposée, ou si deux serveurs tournent en même temps.
 *
 * @example
 *   await markRecapReady({ supabase, videoId });
 *   const stats = await notifyDailyRecap();
 */

const { getPushConfig, sendToAll } = require('./push-notifications');

const RECAP_NOTIFICATION_CRON = '*/5 8-19 * * *';
const READY_KEY = 'recap_ready';
const SENT_DAY_KEY = 'recap_sent_day';
const MAX_LISTED_HEADLINES = 2;

/** Jour à Libreville, au format AAAA-MM-JJ. */
function librevilleDay(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

/** Retient la vidéo approuvée, à annoncer au prochain passage. */
async function markRecapReady({ supabase, videoId, now = new Date() }) {
  const { error } = await supabase
    .from('push_state')
    .upsert({ key: READY_KEY, value: videoId, updated_at: now.toISOString() }, { onConflict: 'key' });
  if (error) throw error;
}

function buildRecapNotification(video) {
  const headlines = String(video.description || '').split(' · ').map((part) => part.trim()).filter(Boolean);
  const listed = headlines.slice(0, MAX_LISTED_HEADLINES);
  const others = headlines.length - listed.length;
  if (others > 0) listed.push(`+ ${others} ${others > 1 ? 'autres sujets' : 'autre sujet'} en vidéo`);
  return {
    title: '▶ La vidéo du jour',
    body: listed.join('\n') || 'L\'essentiel de l\'actualité en vidéo',
    // L'identifiant change chaque jour : sans lui, une application restée ouverte
    // sur la vidéo de la veille ne se rechargerait pas.
    url: `/video-du-jour/?v=${video.id}`,
    image: null,
    tag: 'video-du-jour',
  };
}

/** Réserve l'envoi du jour ; faux s'il a déjà eu lieu. */
async function _claimDay({ supabase, day, now }) {
  const { error: seedError } = await supabase
    .from('push_state')
    .upsert({ key: SENT_DAY_KEY, value: '' }, { onConflict: 'key', ignoreDuplicates: true });
  if (seedError) throw seedError;
  const { data, error } = await supabase
    .from('push_state')
    .update({ value: day, updated_at: now.toISOString() })
    .eq('key', SENT_DAY_KEY)
    .neq('value', day)
    .select('key');
  if (error) throw error;
  return Boolean(data && data.length > 0);
}

/** Annonce la vidéo approuvée du jour, une seule fois. Sans vidéo du jour, ne fait rien. */
async function notifyDailyRecap({
  supabase = require('../supabase-config').supabase,
  config = getPushConfig(),
  send,
  now = new Date(),
} = {}) {
  if (!config.enabled) return { skipped: 'non configuré' };

  const { data: ready, error: readyError } = await supabase
    .from('push_state').select('value').eq('key', READY_KEY).maybeSingle();
  if (readyError) throw readyError;
  if (!ready) return { skipped: 'aucune vidéo approuvée' };

  const { data: video, error: videoError } = await supabase
    .from('hero_videos')
    .select('id, description, is_active, created_at')
    .eq('id', ready.value)
    .maybeSingle();
  if (videoError) throw videoError;
  const day = librevilleDay(now);
  if (!video || !video.is_active || librevilleDay(new Date(video.created_at)) !== day) {
    return { skipped: 'pas de vidéo approuvée aujourd\'hui' };
  }

  if (!(await _claimDay({ supabase, day, now }))) return { skipped: 'déjà annoncée' };
  const stats = await sendToAll({ supabase, notifications: [buildRecapNotification(video)], config, send });
  return { videoId: video.id, ...stats };
}

module.exports = {
  markRecapReady,
  buildRecapNotification,
  notifyDailyRecap,
  RECAP_NOTIFICATION_CRON,
};
