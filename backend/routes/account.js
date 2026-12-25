const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const accountDeletion = require('../services/account-deletion.service');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// DELETE /api/account - Supprimer définitivement son propre compte
router.delete('/', requireAuth, async (req, res) => {
  if (req.body?.confirm !== 'SUPPRIMER') {
    return res.status(400).json({ success: false, error: 'Tapez SUPPRIMER pour confirmer.' });
  }
  try {
    const { status = 200, ...result } = await accountDeletion.deleteAccount(req.user.id, 'self');
    res.status(status).json(result);
  } catch (error) {
    console.error('❌ Suppression de compte:', error.message);
    res.status(500).json({ success: false, error: 'La suppression a échoué, rien n\'a été effacé. Réessayez plus tard.' });
  }
});

// POST /api/account/deletion-requests - Demande sans connexion
router.post('/deletion-requests', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const reason = String(req.body?.reason || '').trim().slice(0, 1000) || null;
  if (email.length > 254 || !EMAIL.test(email)) {
    return res.status(400).json({ success: false, error: 'Adresse e-mail invalide.' });
  }
  try {
    await accountDeletion.requestDeletion(email, reason);
    res.status(201).json({ success: true });
  } catch (error) {
    console.error('❌ Demande de suppression:', error.message);
    res.status(500).json({ success: false, error: 'Demande non enregistrée. Écrivez à contact@gaboninsight.com.' });
  }
});

module.exports = router;
