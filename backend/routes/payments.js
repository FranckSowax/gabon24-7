/**
 * ROUTES DE PAIEMENT MOBILE MONEY (Gabon Insight)
 *
 * Tous les achats passent par ici (veille : POST /api/veille/subscribe, même service):
 * - POST /api/payments/credits      - Achat de crédits
 * - POST /api/payments/subscription  - Abonnement
 * - POST /api/payments/quiz          - Inscription quiz
 * - POST /api/payments/campaign      - Campagnes publicitaires
 * - GET  /api/payments/status/:ref   - Statut d'un paiement (polling)
 * - GET  /api/payments/history       - Historique des paiements
 * - GET  /api/payments/portail/:ref  - Redirection vers la page de paiement E-Billing
 * - GET  /api/payments/health        - Santé du service et du portail
 * - GET  /api/payments/admin         - Derniers paiements (admin)
 * - POST /api/payments/admin/:ref/verifier - Revérifier un paiement (admin)
 */

const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { z } = require('zod');
const ebillingService = require('../services/ebilling-payment.service');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// ============================================
// SCHÉMAS DE VALIDATION
// ============================================

const creditPurchaseSchema = z.object({
  packageId: z.string().uuid('Package ID invalide'),
});

const subscriptionPaymentSchema = z.object({
  planSlug: z.enum(['premium', 'discovery', 'pro'], { message: 'Plan invalide' }),
  duration: z.number().int().min(1).max(12).optional().default(1),
});

const quizPaymentSchema = z.object({
  quizId: z.string().min(1, 'Quiz ID requis'),
});

const campaignPaymentSchema = z.object({
  campaignIds: z.array(z.string().uuid()).min(1, 'Au moins une campagne requise').max(50),
  // Indicatif uniquement: le montant facturé est recalculé côté serveur à partir
  // des campagnes en base. S'il diffère, le paiement est refusé (panier périmé).
  amount: z.number().positive().optional(),
});

// ============================================
// PAIEMENTS PAR TYPE
// ============================================

/**
 * POST /api/payments/credits
 * Initie un paiement E-Billing pour achat de crédits
 */
router.post('/credits', requireAuth, async (req, res) => {
  try {
    const validation = creditPurchaseSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: validation.error.issues[0].message,
      });
    }

    const { packageId } = validation.data;
    const userId = req.user.id;

    const result = await ebillingService.initiateCreditPurchase({
      userId,
      packageId,
      userEmail: req.user.email,
      userName: req.user.metadata?.full_name || 'Client Gabon Insight',
    });

    if (!result.success) {
      return res.status(result.http_code || 400).json({
        success: false,
        error: result.error || 'Erreur lors du paiement',
      });
    }

    res.json({
      success: true,
      message: 'Facture créée. Redirection vers le portail de paiement.',
      data: result,
    });

  } catch (error) {
    console.error('❌ Erreur paiement crédits:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/payments/subscription
 * Initie un paiement E-Billing pour abonnement
 */
router.post('/subscription', requireAuth, async (req, res) => {
  try {
    const validation = subscriptionPaymentSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: validation.error.issues[0].message,
      });
    }

    const { planSlug, duration } = validation.data;
    const userId = req.user.id;

    const result = await ebillingService.initiateSubscriptionPayment({
      userId,
      planSlug,
      duration,
      userEmail: req.user.email,
      userName: req.user.metadata?.full_name || 'Client Gabon Insight',
    });

    if (!result.success) {
      return res.status(result.http_code || 400).json(result);
    }

    res.json({
      success: true,
      message: 'Facture créée. Redirection vers le portail de paiement.',
      data: result,
    });

  } catch (error) {
    console.error('❌ Erreur paiement abonnement:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/payments/quiz
 * Initie un paiement E-Billing pour inscription quiz
 */
router.post('/quiz', requireAuth, async (req, res) => {
  try {
    const validation = quizPaymentSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: validation.error.issues[0].message,
      });
    }

    const { quizId } = validation.data;
    const userId = req.user.id;

    const result = await ebillingService.initiateQuizPayment({
      userId,
      quizId,
      userEmail: req.user.email,
      userName: req.user.metadata?.full_name || 'Client Gabon Insight',
    });

    if (!result.success) {
      return res.status(result.http_code || 400).json(result);
    }

    res.json({
      success: true,
      message: 'Facture créée. Redirection vers le portail de paiement.',
      data: result,
    });

  } catch (error) {
    console.error('❌ Erreur paiement quiz:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/payments/campaign
 * Initie un paiement E-Billing pour campagne publicitaire
 */
router.post('/campaign', requireAuth, async (req, res) => {
  try {
    const validation = campaignPaymentSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: validation.error.issues[0].message,
      });
    }

    const { campaignIds, amount } = validation.data;
    const userId = req.user.id;

    const result = await ebillingService.initiateCampaignPayment({
      userId,
      campaignIds,
      expectedAmount: amount,
      userEmail: req.user.email,
      userName: req.user.metadata?.full_name || 'Client Gabon Insight',
    });

    if (!result.success) {
      return res.status(result.http_code || 400).json(result);
    }

    res.json({
      success: true,
      message: 'Facture créée. Redirection vers le portail de paiement.',
      data: result,
    });

  } catch (error) {
    console.error('❌ Erreur paiement campagne:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================
// STATUT & HISTORIQUE
// ============================================

/**
 * GET /api/payments/status/:reference
 * Vérifie le statut d'un paiement (polling frontend)
 * Vérifie aussi auprès de E-Billing si le paiement est toujours pending
 */
router.get('/status/:reference', requireAuth, async (req, res) => {
  try {
    const { reference } = req.params;

    if (!reference) {
      return res.status(400).json({
        success: false,
        error: 'Référence requise',
      });
    }

    // Un utilisateur ne peut consulter (et relancer) que ses propres paiements
    const result = await ebillingService.checkPaymentStatus(reference, req.user.id);
    res.json(result);

  } catch (error) {
    console.error('❌ Erreur vérification statut:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/payments/history
 * Récupère l'historique des paiements de l'utilisateur
 * Auto-réconcilie les paiements pending avant de retourner l'historique
 */
router.get('/history', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const limit = parseInt(req.query.limit) || 20;

    // Auto-réconciliation: vérifier les paiements pending en arrière-plan
    ebillingService.reconcileUserPayments(userId).catch(err => {
      console.warn('⚠️ Auto-reconciliation error:', err.message);
    });

    const result = await ebillingService.getUserPaymentHistory(userId, limit);
    res.json(result);

  } catch (error) {
    console.error('❌ Erreur historique:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/payments/reconcile
 * Réconcilie manuellement les paiements pending de l'utilisateur
 */
router.post('/reconcile', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const result = await ebillingService.reconcileUserPayments(userId);
    res.json(result);
  } catch (error) {
    console.error('❌ Erreur réconciliation:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/payments/retry-credits/:reference
 * Relance le traitement des crédits pour un paiement completed mais non crédité
 */
router.post('/retry-credits/:reference', requireAuth, async (req, res) => {
  try {
    const { reference } = req.params;
    const userId = req.user.id;

    const { data: payment, error } = await ebillingService.supabase
      .from('ebilling_payments')
      .select('*')
      .eq('reference', reference)
      .eq('user_id', userId)
      .single();

    if (error || !payment) {
      return res.status(404).json({ success: false, error: 'Paiement non trouvé' });
    }

    if (payment.status !== 'completed') {
      return res.json({ success: false, error: `Paiement non complété (status: ${payment.status})` });
    }

    const { delivered } = await ebillingService.settlePayment(payment);
    if (!delivered) {
      return res.status(503).json({
        success: false,
        error: 'Paiement reçu, activation en cours. Un nouvel essai aura lieu automatiquement.',
      });
    }

    res.json({ success: true, message: 'Achat livré', already_granted: payment.credits_granted === true });

  } catch (error) {
    console.error('❌ Erreur retry crédits:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================
// REDIRECTION VERS E-BILLING
// ============================================

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * GET /api/payments/portail/:reference
 * Page qui poste la facture vers E-Billing. Ouverte par le navigateur, donc sans jeton :
 * la référence est imprévisible et la page n'affiche aucune donnée personnelle.
 * Peut être rouverte sans créer de seconde facture.
 */
router.get('/portail/:reference', async (req, res) => {
  try {
    const { reference } = req.params;
    const invoice = await ebillingService.getPayableInvoice(reference);
    // Déjà payé, expiré ou inconnu : la page d'attente affichera l'état réel
    if (!invoice) return res.redirect(302, ebillingService.returnUrl(reference));

    const nonce = crypto.randomBytes(16).toString('base64');
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; form-action https:; base-uri 'none'; frame-ancestors 'none'`,
    });
    res.type('html').send(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Redirection vers le paiement</title></head>
<body>
<form id="f" method="post" action="${escapeHtml(invoice.postUrl)}">
<input type="hidden" name="invoice_number" value="${escapeHtml(invoice.billId)}">
<input type="hidden" name="eb_callbackurl" value="${escapeHtml(invoice.returnUrl)}">
<p>Redirection vers le paiement Mobile Money…</p>
<noscript><button type="submit">Continuer</button></noscript>
</form>
<script nonce="${nonce}">document.getElementById('f').submit()</script>
</body></html>`);
  } catch (error) {
    console.error('❌ Erreur redirection paiement:', error.message);
    res.status(503).type('text').send('Paiement Mobile Money momentanément indisponible. Réessayez dans un instant.');
  }
});

// ============================================
// SANTÉ DU SERVICE
// ============================================

/**
 * GET /api/payments/health
 * Endpoint de vérification de santé
 */
router.get('/health', async (req, res) => {
  res.json({
    status: 'ok',
    service: 'payments',
    ...await ebillingService.checkHealth(),
    timestamp: new Date().toISOString(),
  });
});

// ============================================
// ADMIN
// ============================================

const STATUSES = ['pending', 'review', 'completed', 'failed', 'cancelled', 'expired'];

router.get('/admin', requireAuth, requireAdmin, async (req, res) => {
  try {
    const status = STATUSES.includes(req.query.status) ? req.query.status : undefined;
    res.json({ success: true, payments: await ebillingService.listPayments({ status }) });
  } catch (error) {
    console.error('❌ Erreur liste des paiements:', error.message);
    res.status(500).json({ success: false, error: 'Liste des paiements indisponible' });
  }
});

/** Relit le statut chez le fournisseur et livre si le paiement est confirmé : même chemin que le client. */
router.post('/admin/:reference/verifier', requireAuth, requireAdmin, async (req, res) => {
  const result = await ebillingService.checkPaymentStatus(req.params.reference);
  res.status(result.success ? 200 : 404).json(result);
});

module.exports = router;
