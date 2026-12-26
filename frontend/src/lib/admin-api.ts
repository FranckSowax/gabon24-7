import { supabase } from '@/lib/supabase'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

/** Appel d'une route réservée aux administrateurs. L'erreur levée porte un message à afficher tel quel. */
export async function adminApi(path: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(`${API_URL}/api/admin${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Le serveur ne répond pas. Réessayez dans un instant.')
  return data
}
