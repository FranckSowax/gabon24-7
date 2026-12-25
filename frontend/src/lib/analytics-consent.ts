/**
 * Mesure d'audience (Google Analytics) : choix du visiteur et pages exclues.
 *
 * WHY: la politique de confidentialité promet qu'aucun cookie tiers n'est
 * déposé sans consentement. Rien n'est donc chargé tant que le visiteur n'a
 * pas accepté, et il peut revenir sur son choix à tout moment.
 */

import { useSyncExternalStore } from 'react'

export const GA_ID = process.env.NEXT_PUBLIC_GA_ID || ''

export type AnalyticsConsent = 'granted' | 'denied'
/** `unset` : pas encore de choix. `loading` : rendu serveur, choix inconnu. */
type ConsentState = AnalyticsConsent | 'unset' | 'loading'

const STORAGE_KEY = 'gi_analytics_consent'
// Le choix est redemandé au bout de six mois.
const MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000

// Pages jamais mesurées : leur adresse peut contenir un jeton de connexion,
// une invitation ou un paiement, ou elles sont réservées à l'équipe.
const PRIVATE_PATHS = /^\/(auth|admin|paiement|checkout|collaboration)/

export function isPrivatePath(pathname: string): boolean {
  return PRIVATE_PATHS.test(pathname)
}

const listeners = new Set<() => void>()
// Repli si le stockage du navigateur est indisponible (navigation privée).
let memoryChoice: AnalyticsConsent | null = null

export function getAnalyticsConsent(): AnalyticsConsent | 'unset' {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (saved && (saved.choice === 'granted' || saved.choice === 'denied') && Date.now() - saved.at < MAX_AGE_MS) {
      return saved.choice
    }
  } catch { /* stockage indisponible ou valeur illisible */ }
  return memoryChoice || 'unset'
}

export function setAnalyticsConsent(choice: AnalyticsConsent): void {
  memoryChoice = choice
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ choice, at: Date.now() })) } catch { /* stockage indisponible */ }
  if (choice === 'denied') deleteAnalyticsCookies()
  listeners.forEach((listener) => listener())
}

function deleteAnalyticsCookies(): void {
  const host = window.location.hostname
  const domains = ['', host, `.${host.split('.').slice(-2).join('.')}`]
  document.cookie.split(';').map((cookie) => cookie.split('=')[0].trim()).filter((name) => /^_ga(_|$)/.test(name)).forEach((name) => {
    domains.forEach((domain) => {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`
    })
  })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Choix modifié dans un autre onglet.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useAnalyticsConsent(): ConsentState {
  return useSyncExternalStore<ConsentState>(subscribe, getAnalyticsConsent, () => 'loading')
}

/** Adresse sans ses paramètres, sauf ceux qui identifient une campagne (utm_*). */
export function publicPageUrl(href: string): string {
  const url = new URL(href)
  const kept = new URLSearchParams()
  url.searchParams.forEach((value, key) => { if (key.startsWith('utm_')) kept.append(key, value) })
  const query = kept.toString()
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`
}
