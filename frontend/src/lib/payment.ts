/**
 * Départ vers la page de paiement, identique pour tous les achats.
 *
 * Le client part dans le même onglet : ouverte après un appel au serveur, une
 * nouvelle fenêtre est bloquée par beaucoup de téléphones. E-Billing le ramène
 * ensuite sur /paiement/attente?ref=…
 */
export type PaymentType = 'credits' | 'subscription' | 'quiz' | 'campaign' | 'veille'

const TYPE_KEY = 'ebilling_payment_type'
const RETRY_KEY = 'payment_retry_page'

export function goToPayment(payment: { reference: string; payment_url?: string }, type: PaymentType): void {
  localStorage.setItem(TYPE_KEY, type)
  localStorage.setItem(RETRY_KEY, window.location.pathname + window.location.search)
  window.location.assign(payment.payment_url || `/paiement/attente?reference=${encodeURIComponent(payment.reference)}`)
}

/** Page d'où le dernier paiement est parti, pour le relancer. */
export function paymentRetryPage(): string {
  const page = localStorage.getItem(RETRY_KEY) || ''
  return /^\/(?![/\\])/.test(page) ? page : '/abonnement'
}

export function clearPayment(): void {
  for (const key of [TYPE_KEY, RETRY_KEY, 'ebilling_payment_reference', 'ebilling_payment_url']) localStorage.removeItem(key)
}
