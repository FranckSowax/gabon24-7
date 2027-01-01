const { requireAuth } = require('./auth');
const supabaseService = require('../supabase-config');
const { professionalSubscribers } = require('../services/veille-included');

/**
 * Réserve une route aux abonnés Professionnel en cours (et aux admins).
 * 401 sans compte, 403 sans abonnement : le navigateur affiche alors l'offre.
 */
function requireProfessional(req, res, next) {
  return requireAuth(req, res, async () => {
    try {
      if (req.user.isAdmin === true) return next();
      const subscribers = await professionalSubscribers({ supabase: supabaseService.supabase, userId: req.user.id });
      if (subscribers.has(req.user.id)) return next();
      return res.status(403).json({
        success: false,
        error: 'Réservé à l\'offre Professionnel',
        code: 'PROFESSIONAL_REQUIRED',
      });
    } catch (error) {
      console.error('❌ Vérification de l\'abonnement Professionnel:', error.message);
      return res.status(503).json({ success: false, error: 'Vérification de l\'abonnement impossible', code: 'SUBSCRIPTION_CHECK_FAILED' });
    }
  });
}

module.exports = { requireProfessional };
