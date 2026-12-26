/** Messages liés aux dossiers de financement. Aucun échec d'envoi ne bloque l'action en cours. */
const { supabase } = require('../supabase-config');

const SITE = (process.env.FRONTEND_URL || 'https://gaboninsight.com').split(',')[0].trim().replace(/\/$/, '');

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** @returns {Promise<boolean>} true seulement si le service d'e-mail a accepté le message */
async function sendMail(message) {
  if (!process.env.SENDGRID_API_KEY || !message.to) return false;
  try {
    const sgMail = require('@sendgrid/mail');
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    await sgMail.send({ from: process.env.SENDGRID_FROM_EMAIL || 'noreply@gabon-insight.com', ...message });
    return true;
  } catch (e) {
    console.error('⚠️ E-mail financement non envoyé:', e.message);
    return false;
  }
}

async function notifyAdmins({ title, message, referenceId, actionUrl = '/admin/financement' }) {
  try {
    const { data: admins, error } = await supabase.from('users').select('id').eq('is_admin', true);
    if (error) throw error;
    if (!admins?.length) return;
    const { error: insErr } = await supabase.from('notifications').insert(admins.map((a) => ({
      user_id: a.id, title, message, type: 'info', category: 'admin', priority: 'high',
      action_url: actionUrl, action_label: 'Voir', reference_type: 'financing_submission', reference_id: referenceId,
    })));
    if (insErr) throw insErr;
  } catch (e) {
    console.error('⚠️ Notification admin financement:', e.message);
  }
}

/** Porteur du projet : application, WhatsApp si un numéro est connu, e-mail. */
async function notifyApplicant({ submission, title, message, type = 'info' }) {
  const result = { inApp: false, whatsapp: false, email: false };
  if (!submission?.user_id) return result;
  const actionUrl = submission.project_id
    ? `/business/mes-projets/${submission.project_id}/dossier-financement`
    : '/business/mes-projets';

  const saved = await require('./notification-service').sendUserNotification(submission.user_id, {
    title, message, type, category: 'project', priority: 'high', actionUrl,
    actionLabel: 'Voir mon dossier', referenceType: 'financing_submission', referenceId: submission.id,
  });
  result.inApp = !!saved;

  try {
    const { data: pref } = await supabase.from('user_sector_preferences').select('whatsapp_phone')
      .eq('user_id', submission.user_id).not('whatsapp_phone', 'is', null).limit(1).maybeSingle();
    if (pref?.whatsapp_phone) {
      const r = await require('./whapiService').sendWhatsAppMessage(pref.whatsapp_phone, `*${title}*\n\n${message}\n\n_Gabon Insight_`);
      result.whatsapp = !!r?.success;
    }
  } catch (e) { console.warn('⚠️ WhatsApp financement:', e.message); }

  try {
    const { data } = await supabase.auth.admin.getUserById(submission.user_id);
    result.email = await sendMail({
      to: data?.user?.email, subject: `Gabon Insight — ${title}`,
      text: `${message}\n\nVotre dossier : ${SITE}${actionUrl}`,
    });
  } catch (e) { console.warn('⚠️ E-mail porteur:', e.message); }
  return result;
}

module.exports = { SITE, escapeHtml, sendMail, notifyAdmins, notifyApplicant };
