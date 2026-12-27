'use client'

import { goToPayment } from '@/lib/payment'
import { Suspense, useState, useEffect } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import PurchaseConsent from '@/components/legal/PurchaseConsent'
import {
  CreditCard,
  Loader2,
  AlertCircle,
  ArrowLeft,
  Zap,
  Lock,
  Wallet,
} from 'lucide-react'

type PaymentType = 'credits' | 'subscription' | 'quiz'

interface PaymentConfig {
  type: PaymentType
  amount: number
  description: string
  packageId?: string
  planSlug?: string
  quizId?: string
  credits?: number
  bonus?: number
  planName?: string
  duration?: number
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://gabon24-7-production.up.railway.app'

function PaiementContent() {
  const { user, loading: authLoading } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null)
  const [isInitializing, setIsInitializing] = useState(true)
  const [accepted, setAccepted] = useState(false)

  // Récupérer les paramètres de paiement depuis l'URL
  useEffect(() => {
    if (!searchParams) {
      setIsInitializing(false)
      return
    }

    const type = searchParams.get('type') as PaymentType
    const amountStr = searchParams.get('amount')
    const amount = amountStr ? parseInt(amountStr) : 0
    const description = searchParams.get('description') || ''

    if (!type && !amountStr) {
      const timer = setTimeout(() => {
        setIsInitializing(false)
      }, 500)
      return () => clearTimeout(timer)
    }

    if (!type || !amount) {
      setError('Paramètres de paiement invalides. Veuillez retourner à la page précédente.')
      setIsInitializing(false)
      return
    }

    const config: PaymentConfig = {
      type,
      amount,
      description: decodeURIComponent(description),
      packageId: searchParams.get('packageId') || undefined,
      planSlug: searchParams.get('planSlug') || undefined,
      quizId: searchParams.get('quizId') || undefined,
      credits: parseInt(searchParams.get('credits') || '0') || undefined,
      bonus: parseInt(searchParams.get('bonus') || '0') || undefined,
      planName: searchParams.get('planName') || undefined,
      duration: parseInt(searchParams.get('duration') || '1') || 1,
    }

    setPaymentConfig(config)
    setError(null)
    setIsInitializing(false)
  }, [searchParams])

  // Rediriger si non connecté
  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/auth/signup?redirectTo=' + encodeURIComponent('/paiement?' + (searchParams?.toString() || '')))
    }
  }, [user, authLoading, router, searchParams])

  const handleSubmit = async () => {
    if (!user || !paymentConfig || !accepted) return

    setIsLoading(true)
    setError(null)

    try {
      // Récupérer un token frais
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()

      if (sessionError || !sessionData.session) {
        setError('Votre session a expiré. Veuillez vous reconnecter.')
        setTimeout(() => {
          router.push('/auth/signin?redirectTo=' + encodeURIComponent(window.location.pathname + window.location.search))
        }, 2000)
        return
      }

      const token = sessionData.session.access_token

      let endpoint = ''
      let body: any = {}

      switch (paymentConfig.type) {
        case 'credits':
          endpoint = '/api/payments/credits'
          body.packageId = paymentConfig.packageId
          break
        case 'subscription':
          endpoint = '/api/payments/subscription'
          body.planSlug = paymentConfig.planSlug
          body.duration = paymentConfig.duration
          break
        case 'quiz':
          endpoint = '/api/payments/quiz'
          body.quizId = paymentConfig.quizId
          break
      }

      const response = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(body)
      })

      const data = await response.json()

      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Erreur lors de l\'initiation du paiement')
      }

      goToPayment(data.data, paymentConfig.type)

    } catch (err: any) {
      console.error('Erreur paiement:', err)
      setError(err.message || 'Une erreur est survenue')
    } finally {
      setIsLoading(false)
    }
  }

  if (authLoading || isInitializing) return <LoadingFallback />
  if (!user) return null

  if (!paymentConfig) {
    return (
      <Shell>
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-gray-900 mb-2">Achat introuvable</h1>
          <p className="text-gray-600 mb-6">Les informations de l&apos;achat sont incomplètes. Choisissez à nouveau votre offre.</p>
          <button
            onClick={() => router.push('/abonnement')}
            className="px-6 py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-medium transition-colors"
          >
            Voir les offres
          </button>
        </div>
      </Shell>
    )
  }

  const { label, Icon } = TYPES[paymentConfig.type] || TYPES.credits
  const price = `${paymentConfig.amount.toLocaleString('fr-FR')} FCFA`

  return (
    <Shell>
      <button
        onClick={() => router.back()}
        className="flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 mb-4 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Retour
      </button>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-gray-100">
          <h1 className="text-xl font-bold text-gray-900">Vérifiez votre achat</h1>
          <div className="flex items-start gap-4 mt-5">
            <div className="w-12 h-12 bg-orange-100 text-orange-600 rounded-xl flex items-center justify-center flex-shrink-0">
              <Icon className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-sm text-gray-500">{label}</p>
              <p className="font-semibold text-gray-900 break-words">{paymentConfig.description}</p>
            </div>
          </div>
          <dl className="mt-5 space-y-3 text-sm">
            {paymentConfig.credits && (
              <div className="flex justify-between gap-4">
                <dt className="text-gray-600">Crédits ajoutés</dt>
                <dd className="font-semibold text-green-700">
                  {paymentConfig.credits}{paymentConfig.bonus ? ` + ${paymentConfig.bonus} offerts` : ''}
                </dd>
              </div>
            )}
            <div className="flex justify-between items-baseline gap-4">
              <dt className="text-gray-600">Total à payer</dt>
              <dd className="text-2xl font-bold text-gray-900 tabular-nums">{price}</dd>
            </div>
          </dl>
        </div>

        <div className="p-6 space-y-5">
          <PurchaseConsent
            checked={accepted}
            onChange={setAccepted}
            immediateDelivery={paymentConfig.type !== 'quiz'}
          />

          {error && (
            <div role="alert" className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-red-800">{error}</p>
            </div>
          )}

          <button
            onClick={handleSubmit}
            disabled={isLoading || !accepted}
            className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-bold text-lg disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed flex items-center justify-center gap-3 transition-colors"
          >
            {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Lock className="w-5 h-5" />}
            {isLoading ? 'Ouverture du paiement…' : `Payer ${price}`}
          </button>

          <p className="text-sm text-gray-600 text-center">
            Vous payez avec <strong>Airtel Money</strong> ou <strong>Moov Money</strong> sur la page sécurisée E-Billing,
            puis vous revenez ici automatiquement.
          </p>
        </div>
      </div>
    </Shell>
  )
}

const TYPES = {
  credits: { label: 'Achat de crédits', Icon: Zap },
  subscription: { label: 'Abonnement', Icon: CreditCard },
  quiz: { label: 'Inscription au quiz', Icon: Wallet },
}

function Shell({ children }: { children: React.ReactNode }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  return (
    <div className="min-h-screen bg-gray-50">
      <Header onMobileMenuToggle={() => setIsMobileMenuOpen(!isMobileMenuOpen)} />
      <div className="flex min-h-screen w-full">
        <Sidebar isMobileOpen={isMobileMenuOpen} onMobileClose={() => setIsMobileMenuOpen(false)} />
        <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8">
          <div className="max-w-lg mx-auto pt-4">{children}</div>
        </main>
      </div>
    </div>
  )
}

function LoadingFallback() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center">
      <Loader2 className="w-10 h-10 animate-spin text-orange-500" />
      <p className="mt-4 text-gray-600">Chargement…</p>
    </div>
  )
}

export default function PaiementPage() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <PaiementContent />
    </Suspense>
  )
}
