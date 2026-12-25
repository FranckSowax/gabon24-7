'use client'

import { Suspense, useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { supabase } from '@/lib/supabase'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import { Loader2, CheckCircle, XCircle, Clock, RefreshCw, ExternalLink } from 'lucide-react'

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
  const [checkCount, setCheckCount] = useState(0)
  const [isChecking, setIsChecking] = useState(false)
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
      setCheckCount(pollCount)
      setIsChecking(true)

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

            setIsChecking(false)
            setTimeout(() => {
              router.push(`/paiement/succes?reference=${reference}`)
            }, 1500)
            return // Arrêter le polling
          } else if (['failed', 'cancelled', 'expired'].includes(remoteStatus)) {
            setStatus(remoteStatus)
            setIsChecking(false)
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
      } finally {
        setIsChecking(false)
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
    setCheckCount(0)
    setStatus('pending')
    setAttempt((n) => n + 1)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900">
      <Header onMobileMenuToggle={() => setIsMobileMenuOpen(!isMobileMenuOpen)} />

      <div className="flex min-h-screen w-full">
        <Sidebar
          isMobileOpen={isMobileMenuOpen}
          onMobileClose={() => setIsMobileMenuOpen(false)}
        />

        <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8">
          <div className="max-w-lg mx-auto mt-12">
            <div className="bg-gray-800/50 backdrop-blur-xl rounded-3xl border border-gray-700/50 shadow-2xl p-8 text-center">
              {/* Icône animée */}
              <div className="mb-8">
                {(status === 'pending' || status === 'confirming') && (
                  <div className="relative inline-block">
                    <div className="w-24 h-24 mx-auto bg-orange-500/20 rounded-full flex items-center justify-center">
                      <Clock className="w-12 h-12 text-orange-400" />
                    </div>
                    <div className="absolute -top-2 -right-2 w-8 h-8 bg-orange-500 rounded-full flex items-center justify-center animate-bounce">
                      <Loader2 className="w-5 h-5 text-white animate-spin" />
                    </div>
                  </div>
                )}

                {(status === 'late' || status === 'review') && (
                  <div className="w-24 h-24 mx-auto bg-orange-500/20 rounded-full flex items-center justify-center">
                    <Clock className="w-12 h-12 text-orange-400" />
                  </div>
                )}

                {status === 'completed' && (
                  <div className="w-24 h-24 mx-auto bg-green-500/20 rounded-full flex items-center justify-center">
                    <CheckCircle className="w-12 h-12 text-green-400" />
                  </div>
                )}

                {(status === 'failed' || status === 'cancelled' || status === 'expired') && (
                  <div className="w-24 h-24 mx-auto bg-red-500/20 rounded-full flex items-center justify-center">
                    <XCircle className="w-12 h-12 text-red-400" />
                  </div>
                )}
              </div>

              {/* Titre et message */}
              {status === 'confirming' && (
                <>
                  <h1 className="text-2xl font-bold text-white mb-4">Paiement reçu</h1>
                  <p className="text-gray-400">Activation de votre achat en cours...</p>
                </>
              )}

              {(status === 'late' || status === 'review') && (
                <>
                  <h1 className="text-2xl font-bold text-white mb-4">
                    {status === 'late' ? 'Paiement en cours de confirmation' : 'Paiement à vérifier'}
                  </h1>
                  <p className="text-gray-400 mb-6">
                    {status === 'late'
                      ? 'Si vous avez payé, votre achat sera activé automatiquement dès la confirmation. Vous pouvez quitter cette page.'
                      : 'Le montant reçu ne correspond pas au montant attendu. Notre équipe va contrôler votre paiement.'}
                  </p>
                  <p className="text-sm text-gray-400 mb-6">
                    <strong className="text-gray-300">Référence:</strong> {reference}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      onClick={handleManualCheck}
                      className="flex-1 py-3 bg-orange-500 text-white rounded-xl font-medium hover:bg-orange-600 flex items-center justify-center gap-2 transition-colors"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Vérifier à nouveau
                    </button>
                    <button
                      onClick={() => router.push('/mon-profil')}
                      className="flex-1 py-3 bg-gray-700 text-gray-300 rounded-xl font-medium hover:bg-gray-600 transition-colors"
                    >
                      Mon profil
                    </button>
                  </div>
                </>
              )}

              {status === 'pending' && (
                <>
                  <h1 className="text-2xl font-bold text-white mb-4">
                    En attente de paiement
                  </h1>
                  <p className="text-gray-400 mb-6">
                    Complétez votre paiement sur le portail E-Billing.
                    <br />
                    <strong className="text-gray-300">Cette page se mettra à jour automatiquement.</strong>
                  </p>

                  {/* Lien vers le portail */}
                  <div className="mb-6">
                    <p className="text-sm text-gray-500 mb-2">Le portail de paiement ne s&apos;est pas ouvert ?</p>
                    <button
                      onClick={() => {
                        window.open(`${API_URL}/api/payments/portail/${encodeURIComponent(reference || '')}`, '_blank')
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-orange-500/20 text-orange-400 rounded-lg hover:bg-orange-500/30 transition-colors text-sm"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Ouvrir le portail de paiement
                    </button>
                  </div>

                  {/* Animation d'attente */}
                  <div className="flex items-center justify-center gap-2 text-orange-400 mb-6">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-sm">Vérification en cours...</span>
                  </div>

                  {/* Indicateur de progression */}
                  <div className="w-full bg-gray-700 rounded-full h-2 mb-6">
                    <div
                      className="bg-orange-500 h-2 rounded-full transition-all duration-1000"
                      style={{ width: `${Math.min((checkCount / maxChecks) * 100, 100)}%` }}
                    />
                  </div>

                  {/* Instructions */}
                  <div className="bg-gray-700/30 rounded-xl p-4 mb-6 text-left">
                    <p className="text-sm text-gray-400">
                      <strong className="text-gray-300">Référence:</strong> {reference}
                    </p>
                    <p className="text-sm text-gray-500 mt-3">
                      Si le paiement n&apos;aboutit pas:
                    </p>
                    <ul className="text-sm text-gray-500 list-disc list-inside mt-1 space-y-1">
                      <li>Vérifiez que vous avez bien complété le paiement sur le portail</li>
                      <li>Assurez-vous d&apos;avoir un solde suffisant</li>
                      <li>Essayez un autre moyen de paiement</li>
                    </ul>
                  </div>

                  {/* Boutons */}
                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      onClick={handleManualCheck}
                      disabled={isChecking}
                      className="flex-1 py-3 bg-orange-500 text-white rounded-xl font-medium hover:bg-orange-600 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
                    >
                      <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin' : ''}`} />
                      Vérifier le statut
                    </button>
                    <button
                      onClick={() => router.push('/mon-profil')}
                      className="flex-1 py-3 bg-gray-700 text-gray-300 rounded-xl font-medium hover:bg-gray-600 transition-colors"
                    >
                      Annuler
                    </button>
                  </div>
                </>
              )}

              {status === 'completed' && (
                <>
                  <h1 className="text-2xl font-bold text-green-400 mb-4">
                    Paiement réussi !
                  </h1>
                  <p className="text-gray-400 mb-6">
                    Votre paiement a été confirmé. Redirection en cours...
                  </p>
                  <Loader2 className="w-8 h-8 animate-spin text-green-400 mx-auto" />
                </>
              )}

              {(status === 'failed' || status === 'cancelled' || status === 'expired') && (
                <>
                  <h1 className="text-2xl font-bold text-red-400 mb-4">
                    {status === 'cancelled' ? 'Paiement annulé' : 'Paiement échoué'}
                  </h1>
                  <p className="text-gray-400 mb-6">
                    {status === 'cancelled'
                      ? 'Le paiement a été annulé.'
                      : 'Le paiement n\'a pas pu être traité.'}
                    <br />
                    Redirection en cours...
                  </p>
                  <Loader2 className="w-8 h-8 animate-spin text-red-400 mx-auto" />
                </>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

function LoadingFallback() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center">
      <div className="text-center">
        <Loader2 className="w-12 h-12 animate-spin text-orange-500 mx-auto" />
        <p className="mt-4 text-gray-400">Chargement...</p>
      </div>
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
