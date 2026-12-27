/**
 * Veille & alertes : offres, essai de 24 h, abonnement, appareils et e-mail du matin.
 * Les veilles elles-mêmes sont gérées par routes/alerts.js.
 */
const express = require('express');
const { z } = require('zod');
const { supabase } = require('../supabase-config');
const { requireAuth } = require('../middleware/auth');
const { veilleTrialLimiter } = require('../middleware/rate-limiter');
const veilleService = require('../services/veille-subscription.service');
const ebillingService = require('../services/ebilling-payment.service');
const push = require('../services/push-notifications');
const { options } = require('../services/veille-matching');
const mailer = require('../services/mailer');
const { preview, PUSH_TITLE } = require('../services/veille-alerts');
const { alertSchema } = require('./alerts');

const router = express.Router();
const subscribeSchema = z.object({
  planSlug: z.enum(['particulier', 'pro', 'entreprise'], { error: 'Choisissez une offre' }),
  duration: z.coerce.number().int().min(1).max(12).optional().default(1),
  alert: alertSchema,
});
const emailSchema = z.object({ email: z.email({ error: 'Adresse e-mail invalide' }).max(255).transform((email) => email.toLowerCase()) });
const idSchema = z.object({ id: z.uuid() });

const ok = ({ data, error, count }) => {
  if (error) throw new Error(error.message);
  return count ?? data;
};
/** Enveloppe commune : validation du corps, erreurs sans détail technique. */
const handle = (schema, action) => async (req, res) => {
  try {
    let body = null;
    if (schema) {
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Données invalides' });
      body = parsed.data;
    }
    return await action(req, res, body);
  } catch (error) {
    console.error(`❌ Veille ${req.method} ${req.path} :`, error.message);
    return res.status(500).json({ success: false, error: 'Service momentanément indisponible' });
  }
};

// ---------- Public ----------
router.get('/plans', handle(null, async (req, res) => {
  const plans = ok(await supabase.from('veille_plans').select('*').eq('is_active', true).order('sort_order', { ascending: true }));
  res.json({ success: true, plans });
}));

router.get('/options', (req, res) => res.json({ success: true, ...options() }));

// Combien d'articles cette veille aurait retenus cette semaine : aide à régler son étendue.
router.post('/preview', handle(alertSchema, async (req, res, alert) => {
  res.json({ success: true, ...(await preview(alert)) });
}));

// Lien de l'e-mail du matin. L'identifiant, impossible à deviner, tient lieu de preuve.
router.post('/recap/unsubscribe', handle(idSchema, async (req, res, { id }) => {
  const rows = ok(await supabase.from('veille_recap_recipients')
    .update({ unsubscribed_at: new Date().toISOString() }).eq('id', id).select('id'));
  if (!rows.length) return res.status(404).json({ success: false, error: 'Lien inconnu ou déjà supprimé' });
  return res.json({ success: true });
}));

// ---------- Compte ----------
router.get('/subscription', requireAuth, handle(null, async (req, res) => {
  const [subscription, devices, trialAvailable] = await Promise.all([
    veilleService.checkSubscriptionStatus(req.user.id),
    supabase.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', req.user.id),
    veilleService.isTrialAvailable(req.user.id, req.user.email),
  ]);
  res.json({
    success: true, subscription, subscribed: subscription !== null,
    devices: ok(devices), trialAvailable,
  });
}));

router.get('/limits', requireAuth, handle(null, async (req, res) => {
  const limits = await veilleService.getUserLimits(req.user.id);
  const count = ok(await supabase.from('user_alerts').select('id', { count: 'exact', head: true }).eq('user_id', req.user.id));
  res.json({ success: true, ...limits, currentAlertCount: count });
}));

router.post('/trial', veilleTrialLimiter, requireAuth, handle(z.object({ alert: alertSchema }), async (req, res, { alert }) => {
  if (alert.keywords.length > 3 || alert.categories.length > 3) {
    return res.status(400).json({ success: false, error: 'L’essai permet 3 activités et 3 mots-clés.' });
  }
  const result = await veilleService.startTrial({ userId: req.user.id, email: req.user.email, alert });
  if (!result.success) {
    return res.status(409).json({ success: false, alreadyUsed: true, error: 'Vous avez déjà utilisé votre essai gratuit. Choisissez une offre pour continuer.' });
  }
  return res.status(201).json(result);
}));

router.post('/subscribe', requireAuth, handle(subscribeSchema, async (req, res, { planSlug, duration, alert }) => {
  const plan = ok(await supabase.from('veille_plans').select('*').eq('slug', planSlug).eq('is_active', true).maybeSingle());
  if (!plan) return res.status(404).json({ success: false, error: 'Offre introuvable' });
  const max = plan.max_keywords_per_alert;
  if (max !== -1 && (alert.keywords.length > max || alert.categories.length > max)) {
    return res.status(400).json({ success: false, error: `L’offre ${plan.name} permet ${max} mots-clés et ${max} activités par veille.` });
  }
  const { data: profile } = await supabase.from('users').select('email, full_name').eq('id', req.user.id).maybeSingle();
  const result = await ebillingService.initiatePayment({
    userId: req.user.id,
    amount: plan.price_monthly * duration,
    reference: ebillingService.generateReference(),
    type: 'veille_subscription',
    planSlug: plan.slug,
    planName: plan.name,
    planDuration: duration,
    description: `Gabon Insight - Veille ${plan.name} (${duration} mois)`,
    veillePlanSlug: plan.slug,
    veilleAlert: alert,
    userEmail: profile?.email || req.user.email,
    userName: profile?.full_name || 'Client',
  });
  if (!result.success) return res.status(result.http_code || 400).json(result);
  return res.json({ ...result, plan: { slug: plan.slug, name: plan.name, price: plan.price_monthly } });
}));

// Notification d'essai : le client vérifie que son téléphone la reçoit bien.
router.post('/test-notification', veilleTrialLimiter, requireAuth, handle(null, async (req, res) => {
  const { sent } = await push.sendToUser({
    supabase, userId: req.user.id,
    notifications: [{ title: PUSH_TITLE, body: 'Tout fonctionne : vos articles arriveront ici.', url: '/veille', tag: 'veille-essai' }],
  });
  if (!sent) return res.status(409).json({ success: false, error: 'Aucun appareil n’a pu être joint. Réactivez les notifications.' });
  return res.json({ success: true });
}));

// ---------- E-mail du matin ----------
// E-mail d'essai, à l'adresse du compte seulement.
router.post('/test-email', veilleTrialLimiter, requireAuth, handle(null, async (req, res) => {
  try {
    await mailer.send({
      to: req.user.email, subject: 'Gabon Insight : e-mail de test',
      text: 'Tout fonctionne : le récapitulatif de votre veille arrivera à cette adresse, chaque matin vers 7 h.\n\nhttps://gaboninsight.com/veille',
      html: '<p>Tout fonctionne : le récapitulatif de votre veille arrivera à cette adresse, chaque matin vers 7 h.</p><p><a href="https://gaboninsight.com/veille">Ouvrir ma veille</a></p>',
    });
  } catch (error) {
    console.error('❌ E-mail de test :', error.message);
    return res.status(502).json({ success: false, error: 'L’e-mail n’a pas pu partir. Réessayez plus tard.' });
  }
  return res.json({ success: true });
}));

router.get('/recipients', requireAuth, handle(null, async (req, res) => {
  const [limits, recipients] = await Promise.all([
    veilleService.getUserLimits(req.user.id),
    supabase.from('veille_recap_recipients').select('id, email, unsubscribed_at').eq('user_id', req.user.id).order('created_at'),
  ]);
  res.json({ success: true, recipients: ok(recipients), max: limits.maxRecapEmails, accountEmail: req.user.email.toLowerCase() });
}));

router.post('/recipients', requireAuth, handle(emailSchema, async (req, res, { email }) => {
  const [limits, result] = await Promise.all([
    veilleService.getUserLimits(req.user.id),
    supabase.from('veille_recap_recipients').select('id, email, unsubscribed_at').eq('user_id', req.user.id),
  ]);
  const recipients = ok(result);
  const existing = recipients.find((row) => row.email === email);
  if (existing) {
    // Une personne qui s'est désinscrite n'est pas réinscrite par quelqu'un d'autre.
    if (existing.unsubscribed_at && email !== req.user.email.toLowerCase()) {
      return res.status(409).json({ success: false, error: 'Cette personne ne souhaite plus recevoir le récapitulatif.' });
    }
    if (existing.unsubscribed_at) ok(await supabase.from('veille_recap_recipients').update({ unsubscribed_at: null }).eq('id', existing.id));
    return res.json({ success: true });
  }
  if (recipients.length >= limits.maxRecapEmails) {
    return res.status(403).json({ success: false, error: `Votre offre permet ${limits.maxRecapEmails} adresse(s).` });
  }
  ok(await supabase.from('veille_recap_recipients').insert({ user_id: req.user.id, email }));
  return res.status(201).json({ success: true });
}));

router.delete('/recipients/:id', requireAuth, handle(null, async (req, res) => {
  if (!idSchema.safeParse(req.params).success) return res.status(404).json({ success: false, error: 'Adresse introuvable' });
  ok(await supabase.from('veille_recap_recipients').delete().eq('id', req.params.id).eq('user_id', req.user.id));
  return res.json({ success: true });
}));

module.exports = router;
