const express = require('express');
const router = express.Router();
const supabaseService = require('../supabase-config');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validation');
const { z } = require('zod');

// ==================== SCHÉMAS DE VALIDATION ====================
const consumePremiumSchema = z.object({
  userId: z.string().uuid('userId invalide').optional().nullable(), // ignoré: l'identité vient du JWT
  serviceName: z.string().max(100).optional().nullable(),
  amount: z.coerce.number().int().positive('amount positif requis').max(1_000_000),
  description: z.string().max(500).optional().nullable(),
}).passthrough();

// ============================================
// 1. GET /api/credits-premium/packages - Liste des packages
// ============================================
router.get('/packages', async (req, res) => {
  try {
    const { data: packages, error } = await supabaseService.supabase
      .from('credit_packages')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (error) throw error;

    res.json({ success: true, packages: packages || [] });
  } catch (error) {
    console.error('❌ Erreur récupération packages:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================
// Achat de crédits : uniquement par POST /api/payments/credits, livré après
// confirmation du paiement. Les anciens circuits d'achat ont été retirés.
// ============================================
router.post('/purchase', (req, res) => {
  res.status(410).json({ success: false, error: 'Endpoint retiré. Utilisez POST /api/payments/credits pour acheter des crédits.' });
});

// ============================================
// 4. GET /api/credits-premium/balance/:userId
// ============================================
router.get('/balance/:userId', requireAuth, async (req, res) => {
  try {
    const { userId } = req.params;
    if (userId !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Accès refusé' });
    }
    const { data: userCredits } = await supabaseService.supabase
      .from('user_credits')
      .select('*')
      .eq('user_id', userId)
      .single();

    const balance = userCredits?.balance || 0;
    const bonusBalance = userCredits?.bonus_balance || 0;

    res.json({
      success: true,
      balance,
      bonus_balance: bonusBalance,
      total_balance: balance + bonusBalance
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================
// 5. POST /api/credits-premium/consume - Consommer des crédits
// ============================================
router.post('/consume', requireAuth, validateBody(consumePremiumSchema), async (req, res) => {
  try {
    const userId = req.user.id; // Jamais depuis le body: on ne débite que son propre compte
    const { serviceName, amount, description } = req.body;

    const { data, error } = await supabaseService.supabase
      .rpc('consume_credits', {
        p_user_id: userId,
        p_amount: amount,
        p_service_name: serviceName,
        p_description: description || `Utilisation ${serviceName}`
      });

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
