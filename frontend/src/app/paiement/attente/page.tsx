'use client'

import { Suspense, useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { supabase } from '@/lib/supabase'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import { Loader2, CheckCircle, XCircle, Clock, RefreshCw } from 'lucide-react'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://gabon24-7-production.up.railway.app'

// confirming : payé, livraison en cours ; late : toujours pas confirmé après 5 minutes
type PaymentStatus = 'pending' | 'confirming' | 'late' | 'review' | 'completed' | 'failed' | 'cancelled' | 'expired'

function AttenteContent() {
  useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  // `ref` : retour depuis E-Billing ; `reference` : navigation dans le site
  const reference = searchParams?.get('ref') || searchParams?.get('reference') || null

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [status, setStatus] = useState<PaymentStatus>('pending')
  const [attempt, setAttempt] = useState(0)

  const maxChecks = 100 // 5 minutes à raison d'une vérification toutes les 3 s

  // Le retour du client ne prouve rien : seul le serveur dit si le paiement est confirmé
  useEffect(() => {
    if (!reference) {
      router.push('/mon-profil')
      return
    }

    let cancelled = false
    let pollCount = 0
    let timeoutId: NodeJS.Timeout

    const checkStatus = async () => {
      if (cancelled) return
      if (pollCount >= maxChecks) {
        setStatus('late')
        return
      }
      pollCount++

      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData?.session?.access_token

        const response = await fetch(`${API_URL}/api/payments/status/${reference}`, {
          headers: {
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
          },
        })

        if (cancelled) return
        const data = await response.json()

        if (data.success && data.payment) {
          const { status: remoteStatus, delivered } = data.payment

          if (remoteStatus === 'completed' && delivered) {
            setStatus('completed')
            // Notifier tous les composants que les crédits ont changé
            window.dispatchEvent(new Event('credits-updated'))

            setTimeout(() => {
              router.push(`/paiement/succes?reference=${reference}`)
            }, 1500)
            return // Arrêter le polling
          } else if (['failed', 'cancelled', 'expired'].includes(remoteStatus)) {
            setStatus(remoteStatus)
            setTimeout(() => {
              router.push(`/paiement/echec?reference=${reference}&reason=${remoteStatus}`)
            }, 1500)
            return // Arrêter le polling
          } else if (remoteStatus === 'review') {
            setStatus('review')
            return
          }
          // Payé mais pas encore livré : chaque vérification relance la livraison
          setStatus(remoteStatus === 'completed' ? 'confirming' : 'pending')
        }
      } catch (error) {
        console.warn('Erreur vérification statut:', error)
      }

      // Continuer le polling si pas de statut final
      if (!cancelled) {
        timeoutId = setTimeout(checkStatus, 3000)
      }
    }

    // Premier check après 1s, puis toutes les 3s
    timeoutId = setTimeout(checkStatus, 1000)

    return () => {
      cancelled = true
      clearTimeout(timeoutId)
    }
  }, [reference, router, attempt])

  const handleManualCheck = () => {
    setStatus('pending')
    setAttempt((n) => n + 1)
  }

  const { Icon, tone, title, text } = SCREENS[status]
  const waiting = status === 'pending' || status === 'confirming'
  const leaving = ['completed', 'failed', 'cancelled', 'expired'].includes(status)

  return (
    <div className="min-h-screen bg-gray-50">
      <Header onMobileMenuToggle={() => setIsMobileMenuOpen(!isMobileMenuOpen)} />

      <div className="flex min-h-screen w-full">
        <Sidebar isMobileOpen={isMobileMenuOpen} onMobileClose={() => setIsMobileMenuOpen(false)} />

        <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8">
          <div className="max-w-lg mx-auto pt-4 sm:pt-8">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8 text-center">
              <div role="status">
                <div className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center ${tone}`}>
                  {waiting ? <Loader2 className="w-8 h-8 animate-spin" /> : <Icon className="w-8 h-8" />}
                </div>
                <h1 className="text-xl font-bold text-gray-900 mt-5">{title}</h1>
                <p className="text-gray-600 mt-2">{text}</p>
              </div>

              {!leaving && status !== 'confirming' && (
                <div className="space-y-3 mt-6">
                  {status === 'pending' ? (
                    <button
                      onClick={() => window.location.assign(`${API_URL}/api/payments/portail/${encodeURIComponent(reference || '')}`)}
                      className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-semibold transition-colors"
                    >
                      Reprendre le paiement
                    </button>
                  ) : (
                    <button
                      onClick={handleManualCheck}
                      className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Vérifier à nouveau
                    </button>
                  )}
                  <button
                    onClick={() => router.push('/mon-profil')}
                    className="w-full py-3 border border-gray-300 text-gray-700 hover:bg-gray-50 rounded-xl font-medium transition-colors"
                  >
                    Mon profil
                  </button>
                </div>
              )}

              {reference && (
                <p className="text-xs text-gray-500 mt-6 break-all">
                  Référence : <span className="font-mono">{reference}</span>
                </p>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

const SCREENS: Record<PaymentStatus, { Icon: typeof Clock; tone: string; title: string; text: string }> = {
  pending: {
    Icon: Clock, tone: 'bg-orange-100 text-orange-600', title: 'Vérification du paiement…',
    text: 'Si vous avez payé, la confirmation arrive en général en quelques instants. Vous pouvez aussi quitter cette page : votre achat sera activé quand même.',
  },
  confirming: { Icon: Clock, tone: 'bg-orange-100 text-orange-600', title: 'Paiement reçu', text: 'Nous activons votre achat…' },
  late: {
    Icon: Clock, tone: 'bg-orange-100 text-orange-600', title: 'Paiement en cours de confirmation',
    text: 'Si vous avez payé, votre achat sera activé automatiquement dès la confirmation. Vous pouvez quitter cette page.',
  },
  review: {
    Icon: Clock, tone: 'bg-orange-100 text-orange-600', title: 'Paiement à vérifier',
    text: 'Le montant reçu ne correspond pas au montant attendu. Notre équipe va contrôler votre paiement.',
  },
  completed: { Icon: CheckCircle, tone: 'bg-green-100 text-green-600', title: 'Paiement réussi', text: 'Votre paiement est confirmé.' },
  failed: { Icon: XCircle, tone: 'bg-red-100 text-red-600', title: 'Paiement échoué', text: "Le paiement n'a pas pu être traité." },
  cancelled: { Icon: XCircle, tone: 'bg-red-100 text-red-600', title: 'Paiement annulé', text: 'Le paiement a été annulé.' },
  expired: { Icon: XCircle, tone: 'bg-red-100 text-red-600', title: 'Délai dépassé', text: "Le paiement n'a pas été confirmé à temps." },
}

function LoadingFallback() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center">
      <Loader2 className="w-10 h-10 animate-spin text-orange-500" />
      <p className="mt-4 text-gray-600">Chargement…</p>
    </div>
  )
}

export default function AttentePaiementPage() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <AttenteContent />
    </Suspense>
  )
}
