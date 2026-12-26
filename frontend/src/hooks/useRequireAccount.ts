'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'

/**
 * Demande un compte (sans abonnement) avant d'afficher un formulaire, puis
 * ramène le visiteur sur la page. Fait à l'ouverture et non à l'envoi : les
 * fichiers choisis seraient perdus pendant la connexion.
 *
 * @example
 *   useRequireAccount('/marketing/publicite/banner-home')
 */
export function useRequireAccount(path: string): void {
  const router = useRouter()
  const { user, loading } = useAuth()

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/auth/signin?redirectTo=${encodeURIComponent(path)}`)
    }
  }, [user, loading, path, router])
}
