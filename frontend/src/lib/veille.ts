/** Veille : appels au serveur et choix proposés au client. */
import { useEffect, useState } from 'react'
import { API_URL } from '@/lib/api-config'

export interface VeilleAlert {
  name?: string
  keywords: string[]
  /** Clés d'activité fournies par /api/veille/options */
  categories: string[]
  /** Activité écrite par le client (« Autre ») */
  other_activity: string | null
  /** precis : titre et mots-clés de l'article ; large : résumé compris */
  scope: 'precis' | 'large'
  zone: string | null
}
export interface SavedAlert extends VeilleAlert { id: string; name: string; is_active: boolean; /** Termes ajoutés par l'agent de veille */ agent_terms?: string[] }
export interface VeillePlan { slug: string; name: string; description: string; price_monthly: number; max_alerts: number; max_keywords_per_alert: number; features: string[] }
interface Option { key: string; label: string; group?: string }
export interface VeilleOptions { sectors: Option[]; zones: Option[] }

export const EMPTY_ALERT: VeilleAlert = { keywords: [], categories: [], other_activity: null, scope: 'large', zone: null }
export const isChosen = (alert: VeilleAlert) => alert.keywords.length + alert.categories.length > 0 || (alert.other_activity || '').trim().length > 2

/** Appelle le serveur (jeton ajouté par api-auth-bridge) ; lève une erreur lisible par le client. */
export async function veilleApi<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method, signal,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new Error('Connexion impossible. Vérifiez votre réseau, puis réessayez.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.success === false) throw new Error(typeof data.error === 'string' ? data.error : 'Service momentanément indisponible. Réessayez.')
  return data as T
}

function useLoaded<T>(path: string, pick: (data: Record<string, unknown>) => T, initial: T): T {
  const [value, setValue] = useState<T>(initial)
  useEffect(() => {
    const controller = new AbortController()
    veilleApi(path, 'GET', undefined, controller.signal).then((data) => setValue(pick(data))).catch(() => { /* la page reste utilisable */ })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])
  return value
}
const NO_OPTIONS: VeilleOptions = { sectors: [], zones: [] }
export const useVeilleOptions = () => useLoaded('/api/veille/options', (data) => data as unknown as VeilleOptions, NO_OPTIONS)
export const useVeillePlans = () => useLoaded('/api/veille/plans', (data) => data.plans as VeillePlan[], [] as VeillePlan[])

export const sectorLabel = (options: VeilleOptions, key: string) => options.sectors.find((item) => item.key === key)?.label || key
export const zoneLabel = (options: VeilleOptions, key: string | null) => options.zones.find((item) => item.key === key)?.label || 'Tout le Gabon'
export const formatPrice = (amount: number) => `${amount.toLocaleString('fr-FR')} FCFA`

// Choix faits avant de se connecter ou de payer
const DRAFT_KEY = 'gi_veille_draft'
export function saveDraft(alert: VeilleAlert | null): void {
  try { if (alert) localStorage.setItem(DRAFT_KEY, JSON.stringify(alert)); else localStorage.removeItem(DRAFT_KEY) } catch { /* stockage indisponible */ }
}
export function readDraft(): VeilleAlert | null {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    return draft && Array.isArray(draft.keywords) && Array.isArray(draft.categories) ? { ...EMPTY_ALERT, ...draft } : null
  } catch { return null }
}
