/**
 * Grille tarifaire des campagnes publicitaires (FCFA), côté interface.
 *
 * COPIE de backend/services/campaign-pricing.js, qui fait foi : le serveur
 * recalcule toujours le prix et refuse le paiement si le total affiché ne
 * correspond pas. Toute modification doit être faite aux deux endroits.
 *
 * Prix à la semaine, hors taxes, validés le 2026-12-26, sans remise de durée.
 *
 * @example
 *   getCampaignPrice('video-home', 14, true) // 800 000 + 300 000 = 1 100 000
 */

export type PricedCampaignType = 'banner-home' | 'banner-feed' | 'video-home' | 'article-trending'

interface CampaignPricing {
  durations: Record<number, number>
  /** Supplément quand l'équipe crée le visuel, la vidéo ou l'article */
  creation: number
}

/** Prix par durée (en jours) à partir du prix d'une semaine : 1 mois = 4 semaines. */
const weekly = (price: number): Record<number, number> => ({ 7: price, 14: price * 2, 21: price * 3, 30: price * 4 })

export const CAMPAIGN_PRICING: Record<PricedCampaignType, CampaignPricing> = {
  'banner-home': { durations: weekly(150000), creation: 50000 },
  'banner-feed': { durations: weekly(80000), creation: 0 },
  'video-home': { durations: weekly(400000), creation: 300000 },
  'article-trending': { durations: weekly(300000), creation: 150000 },
}

/**
 * Prix d'une campagne selon son type, sa durée et l'option de création.
 * Une durée hors grille retombe sur le tarif d'une semaine ; le serveur, lui,
 * la refusera.
 */
export function getCampaignPrice(type: PricedCampaignType, durationDays: number, creation = false): number {
  const pricing = CAMPAIGN_PRICING[type]
  const base = pricing.durations[durationDays] ?? pricing.durations[7]
  return base + (creation ? pricing.creation : 0)
}

/**
 * Offres vendues sur réservation : elles ne passent pas par le panier, le
 * serveur ne connaît pas encore ces formats. Prix à la semaine, hors taxes.
 */
export const RESERVATION_PRICING = {
  'recap-opening': 200000,
  'pack-discovery': 300000,
} as const

/** Plafond d'un paiement en ligne (MAX_AMOUNT dans ebilling-payment.service.js). */
export const MAX_ONLINE_PAYMENT = 500000

const DURATION_LABELS: [number, string][] = [[7, '1 semaine'], [14, '2 semaines'], [21, '3 semaines'], [30, '1 mois']]

/** Montant lisible, par exemple « 150 000 FCFA ». */
export function formatFcfa(amount: number): string {
  return `${amount.toLocaleString('fr-FR')} FCFA`
}

/** Durées proposées avec leur prix, pour les listes déroulantes et les tableaux. */
export function getDurationOptions(type: PricedCampaignType): { days: number; label: string; price: number }[] {
  return DURATION_LABELS.map(([days, label]) => ({ days, label, price: getCampaignPrice(type, days) }))
}
