/**
 * Grille tarifaire des campagnes publicitaires (FCFA).
 *
 * Source de vérité UNIQUE du prix d'une campagne. Le prix n'est jamais lu dans
 * la requête du navigateur : il est calculé ici à partir du type, de la durée
 * et de l'option de création.
 *
 * WHY: le montant payé était la somme des `budget` envoyés par le navigateur ;
 * en modifiant cette valeur on payait 1 FCFA une campagne à 450 000 FCFA.
 *
 * Prix à la semaine, hors taxes, validés le 2026-12-26. Sans remise de durée :
 * 2 semaines = 2 × la semaine, 3 semaines = 3 ×, 1 mois (30 jours) = 4 ×.
 * La même grille est recopiée côté interface dans
 * frontend/src/lib/campaign-pricing.ts : toute modification doit être faite aux
 * deux endroits (tests/services/campaign-pricing.test.js compare les deux).
 *
 * @example
 *   const { computeCampaignPrice } = require('./campaign-pricing');
 *   computeCampaignPrice({ campaign_type: 'banner-home', duration_days: 14, design_request: true });
 *   // => { ok: true, price: 350000, base: 300000, creation: 50000 }
 */

/** Prix par durée (en jours) à partir du prix d'une semaine. */
const weekly = (price) => Object.freeze({ 7: price, 14: price * 2, 21: price * 3, 30: price * 4 });

const CAMPAIGN_PRICING = Object.freeze({
  'banner-home': Object.freeze({
    durations: weekly(150000),
    creation: 50000, // création du design par l'équipe
  }),
  'banner-feed': Object.freeze({
    durations: weekly(80000),
    creation: 0, // demande de design sans supplément
  }),
  'video-home': Object.freeze({
    durations: weekly(400000),
    creation: 300000, // création de la vidéo par l'équipe
  }),
  'article-trending': Object.freeze({
    durations: weekly(300000),
    creation: 150000, // rédaction de l'article par l'équipe
  }),
});

const CAMPAIGN_TYPES = Object.freeze(Object.keys(CAMPAIGN_PRICING));
const CAMPAIGN_DURATIONS = Object.freeze([7, 14, 21, 30]);

/** Ramène `banner_home` (ancienne écriture) à `banner-home` (écriture en base). */
function normalizeCampaignType(type) {
  return typeof type === 'string' ? type.trim().toLowerCase().replace(/_/g, '-') : type;
}

/**
 * Calcule le prix d'une campagne.
 * @param {object} campaign
 * @param {string} campaign.campaign_type
 * @param {number} campaign.duration_days 7, 14, 21 ou 30
 * @param {boolean} [campaign.design_request] création du visuel / de la vidéo / de l'article
 * @returns {{ok: true, price: number, base: number, creation: number} | {ok: false, error: string}}
 */
function computeCampaignPrice(campaign) {
  const type = normalizeCampaignType(campaign && campaign.campaign_type);
  const pricing = Object.prototype.hasOwnProperty.call(CAMPAIGN_PRICING, type) ? CAMPAIGN_PRICING[type] : null;
  if (!pricing) return { ok: false, error: 'Type de campagne invalide' };

  const duration = Number(campaign.duration_days);
  const base = Object.prototype.hasOwnProperty.call(pricing.durations, duration) ? pricing.durations[duration] : null;
  if (base === null) {
    return { ok: false, error: `Durée non proposée (choix possibles : ${CAMPAIGN_DURATIONS.join(', ')} jours)` };
  }

  const creation = campaign.design_request === true ? pricing.creation : 0;
  return { ok: true, price: base + creation, base, creation };
}

module.exports = {
  CAMPAIGN_PRICING,
  CAMPAIGN_TYPES,
  CAMPAIGN_DURATIONS,
  normalizeCampaignType,
  computeCampaignPrice,
};
