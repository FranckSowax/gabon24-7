/**
 * Notifications push : abonnement des navigateurs.
 *   GET  /api/push/config       clé publique et état du service
 *   POST /api/push/subscribe    enregistre l'abonnement d'un navigateur
 *   POST /api/push/unsubscribe  le supprime
 *
 * Routes publiques (un visiteur non connecté peut s'abonner). Si un compte est
 * connecté, l'appareil lui est rattaché : il reçoit alors sa veille. L'adresse reçue
 * doit être celle d'un service de notification connu : voir push-notifications.js.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { supabase } = require('../supabase-config');
const { optionalAuth, extractToken } = require('../middleware/auth');
const { getPushConfig, isAllowedEndpoint, saveSubscription, removeSubscription } = require('../services/push-notifications');

const router = express.Router();

const pushLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Trop de demandes. Réessayez plus tard.' },
});

const endpointSchema = z.string().max(1000).refine(isAllowedEndpoint, { error: 'Abonnement non reconnu' });
const subscribeSchema = z.object({
  subscription: z.object({
    endpoint: endpointSchema,
    keys: z.object({
      p256dh: z.string().min(20).max(200).regex(/^[A-Za-z0-9_\-+/=]+$/),
      auth: z.string().min(8).max(100).regex(/^[A-Za-z0-9_\-+/=]+$/),
    }),
  }),
});
const unsubscribeSchema = z.object({ endpoint: endpointSchema });

router.get('/config', (req, res) => {
  const config = getPushConfig();
  res.json({ success: true, enabled: config.enabled, publicKey: config.enabled ? config.publicKey : null });
});

router.post('/subscribe', pushLimiter, optionalAuth, async (req, res) => {
  if (!getPushConfig().enabled) {
    return res.status(503).json({ success: false, error: 'Notifications non configurées sur ce serveur' });
  }
  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: 'Abonnement invalide' });
  try {
    // Jeton présent mais refusé (session expirée) : on ne détache pas l'appareil.
    const userId = req.user?.id ?? (extractToken(req) ? undefined : null);
    await saveSubscription({ supabase, subscription: parsed.data.subscription, userAgent: req.headers['user-agent'], userId });
    return res.status(201).json({ success: true });
  } catch (error) {
    console.error('❌ push/subscribe :', error.message);
    return res.status(500).json({ success: false, error: 'Abonnement impossible pour le moment' });
  }
});

router.post('/unsubscribe', pushLimiter, async (req, res) => {
  const parsed = unsubscribeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: 'Abonnement invalide' });
  try {
    await removeSubscription({ supabase, endpoint: parsed.data.endpoint });
    return res.json({ success: true });
  } catch (error) {
    console.error('❌ push/unsubscribe :', error.message);
    return res.status(500).json({ success: false, error: 'Désabonnement impossible pour le moment' });
  }
});

module.exports = router;
