export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

/**
 * Présentation des dossiers aux financeurs, fermée tant que l'avis juridique n'est pas rendu.
 * Le serveur a son propre verrou (FINANCING_REFERRALS_OPEN).
 */
export const REFERRALS_OPEN = process.env.NEXT_PUBLIC_FINANCING_REFERRALS_OPEN === 'true'

/** Appel authentifié ; lève une erreur lisible si le serveur refuse. */
export async function financeApi<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { supabase } = await import('@/lib/auth')
  const { data } = await supabase.auth.getSession()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`
  const res = await fetch(`${API}/api/financement${path}`, {
    method: init.method || 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.success) {
    throw new Error(json?.details?.[0]?.message || json?.error || `Erreur ${res.status}. Réessayez.`)
  }
  return json
}

export const formatFcfa = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === '' ? '—' : `${new Intl.NumberFormat('fr-FR').format(Number(n))} FCFA`

export const PARTNER_TYPES: Record<string, string> = {
  banque: 'Banque',
  microfinance: 'Microfinance',
  fonds: 'Fonds',
  programme_public: 'Programme public',
  investisseur: 'Investisseur',
  autre: 'Autre',
}

export type ReferralStatus = 'sent' | 'info_requested' | 'interested' | 'accepted' | 'declined' | 'withdrawn'

export const REFERRAL_STATUS: Record<ReferralStatus, { label: string; chip: string }> = {
  sent: { label: 'Présenté', chip: 'bg-blue-50 text-blue-800 border-blue-200' },
  info_requested: { label: 'Compléments demandés', chip: 'bg-amber-50 text-amber-800 border-amber-200' },
  interested: { label: 'Intéressé', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  accepted: { label: 'Accord', chip: 'bg-emerald-600 text-white border-emerald-600' },
  declined: { label: 'Décliné', chip: 'bg-rose-50 text-rose-800 border-rose-200' },
  withdrawn: { label: 'Retiré', chip: 'bg-slate-100 text-slate-600 border-slate-200' },
}
