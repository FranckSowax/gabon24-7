/**
 * Envoi d'e-mails par l'API Resend (https://resend.com/docs/api-reference/emails/send-email).
 *
 * Variables : RESEND_API_KEY (obligatoire, sinon rien n'est envoyé) et
 * RESEND_FROM_EMAIL (le domaine doit être vérifié dans Resend).
 */
const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Gabon Insight <noreply@gaboninsight.com>';

const isConfigured = () => Boolean(process.env.RESEND_API_KEY);

if (!isConfigured()) console.warn('⚠️ RESEND_API_KEY non configurée - E-mails désactivés');

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * @param {{to: string|string[], subject: string, html?: string, text?: string, from?: string,
 *   headers?: Record<string, string>, idempotencyKey?: string}} message `idempotencyKey` : un nouvel
 *   essai avec la même clé dans les 24 h ne renvoie pas le message
 * @returns {Promise<{id: string}>}
 * @throws si le service n'est pas configuré ou refuse le message
 */
async function send({ to, subject, html, text, from, headers, idempotencyKey }) {
  if (!isConfigured()) throw new Error('RESEND_API_KEY non configurée');
  const recipients = [].concat(to || []).map((t) => String(t).trim()).filter(Boolean);
  if (!recipients.length) throw new Error('Destinataire manquant');

  const response = await fetch(RESEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: from || process.env.RESEND_FROM_EMAIL || DEFAULT_FROM,
      to: recipients,
      // Un objet tient sur une ligne : les retours viennent parfois d'un titre saisi
      subject: String(subject || '').replace(/[\r\n]+/g, ' '),
      html,
      text,
      ...(headers ? { headers } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Resend ${response.status}: ${data.message || 'envoi refusé'}`);
  return { id: data.id };
}

module.exports = { send, isConfigured, escapeHtml };
