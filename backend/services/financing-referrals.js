/**
 * Présentation des dossiers aux financeurs : fermée par défaut.
 *
 * Cette activité peut relever du règlement COBAC R-2023/02 (intermédiaires en opérations
 * de banque). Ne l'ouvrir qu'après avis juridique, avec les deux variables :
 *   serveur : FINANCING_REFERRALS_OPEN=true
 *   site    : NEXT_PUBLIC_FINANCING_REFERRALS_OPEN=true
 */
const referralsOpen = () => process.env.FINANCING_REFERRALS_OPEN === 'true';

const requireReferralsOpen = (_req, res, next) => (referralsOpen() ? next() : res.status(403).json({
  success: false,
  code: 'referrals_closed',
  error: 'La présentation des dossiers aux financeurs n\'est pas ouverte. Téléchargez votre dossier pour le remettre vous-même.',
}));

module.exports = { referralsOpen, requireReferralsOpen };
