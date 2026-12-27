'use client'

import PurchaseConsent from '@/components/legal/PurchaseConsent'
import { Suspense, useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Shield, X, Plus } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { supabase } from '@/lib/auth'
import { goToPayment } from '@/lib/payment'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://gabon24-7-production.up.railway.app'

interface VeillePlan {
  id: string
  slug: string
  name: string
  price_monthly: number
  features: string[]
}

export default function VeilleSubscribePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full" />
      </div>
    }>
      <VeilleSubscribeContent />
    </Suspense>
  )
}

function VeilleSubscribeContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()

  const planSlug = searchParams?.get('plan') || 'particulier'

  const [plans, setPlans] = useState<VeillePlan[]>([])
  const [selectedPlan, setSelectedPlan] = useState(planSlug)
  const [whatsappNumber, setWhatsappNumber] = useState('')
  const [keywords, setKeywords] = useState<string[]>([])
  const [keywordInput, setKeywordInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Charger les plans
  useEffect(() => {
    fetch(`${API_URL}/api/veille/plans`)
      .then(r => r.json())
      .then(data => {
        if (data.success && data.plans) setPlans(data.plans)
      })
      .catch(() => {})
  }, [])

  // Rediriger si pas connecte
  useEffect(() => {
    if (!authLoading && !user) {
      router.push(`/auth/signin?redirectTo=${encodeURIComponent(`/veille-alertes/subscribe?plan=${planSlug}`)}`)
    }
  }, [authLoading, user, router, planSlug])

  const currentPlan = plans.find(p => p.slug === selectedPlan) || plans[0]

  const [accepted, setAccepted] = useState(false)

  const addKeyword = () => {
    const kw = keywordInput.trim().toLowerCase()
    if (!kw || kw.length < 2) return
    if (keywords.length >= 3) return
    if (keywords.includes(kw)) return
    setKeywords([...keywords, kw])
    setKeywordInput('')
  }

  const removeKeyword = (index: number) => {
    setKeywords(keywords.filter((_, i) => i !== index))
  }

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!whatsappNumber.trim()) {
      setError('Veuillez entrer votre numero WhatsApp')
      return
    }

    const cleanNumber = whatsappNumber.replace(/[\s\-()]/g, '')
    if (!/^\+[1-9]\d{6,14}$/.test(cleanNumber)) {
      setError('Format invalide. Utilisez le format international: +241...')
      return
    }

    if (keywords.length < 2) {
      setError('Veuillez ajouter au moins 2 mots-cles pour votre veille')
      return
    }

    setLoading(true)

    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession()
      if (!currentSession?.access_token) {
        setError('Vous devez etre connecte pour vous abonner')
        setLoading(false)
        return
      }

      const res = await fetch(`${API_URL}/api/veille/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${currentSession.access_token}`
        },
        body: JSON.stringify({
          planSlug: selectedPlan,
          whatsappNumber: cleanNumber,
          keywords
        })
      })

      const data = await res.json()

      if (!res.ok || !data.success) {
        setError(data.error || 'Erreur lors de l\'initiation du paiement')
        return
      }

      goToPayment(data, 'veille')

    } catch {
      setError('Erreur de connexion. Veuillez reessayer.')
    } finally {
      setLoading(false)
    }
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-xl mx-auto px-4 py-10 sm:py-16">
        <Link
          href="/veille-alertes"
          className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 mb-8"
        >
          <ArrowLeft className="w-4 h-4" />
          Retour
        </Link>

        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          S&apos;abonner a Veille & Alertes
        </h1>
        <p className="text-gray-500 mb-8">
          Connecte en tant que <strong>{user.email}</strong>
        </p>

        <form onSubmit={handleSubscribe} className="space-y-6">
          {/* Plan Selection */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">
              Plan choisi
            </label>
            <div className="grid grid-cols-2 gap-3">
              {plans.map(plan => (
                <button
                  key={plan.slug}
                  type="button"
                  onClick={() => setSelectedPlan(plan.slug)}
                  className={`p-4 rounded-xl border-2 text-left transition-all ${
                    selectedPlan === plan.slug
                      ? 'border-orange-500 bg-orange-50'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <div className="font-semibold text-gray-900">{plan.name}</div>
                  <div className="text-sm text-gray-500">
                    {plan.price_monthly.toLocaleString('fr-FR')} FCFA/mois
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* WhatsApp Number */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Numero WhatsApp *
            </label>
            <input
              type="tel"
              value={whatsappNumber}
              onChange={e => setWhatsappNumber(e.target.value)}
              placeholder="+241 XX XX XX XX"
              required
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
            />
            <p className="text-xs text-gray-400 mt-1">
              Format international requis (ex: +24177123456)
            </p>
          </div>

          {/* Keywords */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Mots-cles de veille * <span className="text-gray-400 font-normal">(2 a 3)</span>
            </label>
            <p className="text-xs text-gray-400 mb-2">
              Recevez des alertes WhatsApp quand un article correspond a vos mots-cles.
            </p>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={keywordInput}
                onChange={e => setKeywordInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addKeyword() } }}
                placeholder="Ex: petrole, mines, budget..."
                maxLength={30}
                disabled={keywords.length >= 3}
                className="flex-1 px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none text-sm disabled:bg-gray-50 disabled:text-gray-400"
              />
              <button
                type="button"
                onClick={addKeyword}
                disabled={keywords.length >= 3 || keywordInput.trim().length < 2}
                className="px-3 py-2.5 bg-orange-500 text-white rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            {keywords.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {keywords.map((kw, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 text-orange-700 text-sm rounded-full font-medium">
                    {kw}
                    <button type="button" onClick={() => removeKeyword(i)} className="hover:text-orange-900">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Summary */}
          {currentPlan && (
            <div className="bg-gray-50 rounded-xl p-5">
              <h3 className="font-semibold text-gray-900 mb-3">Resume</h3>
              <div className="flex items-center justify-between mb-2">
                <span className="text-gray-600">Plan {currentPlan.name}</span>
                <span className="font-semibold text-gray-900">
                  {currentPlan.price_monthly.toLocaleString('fr-FR')} FCFA
                </span>
              </div>
              <div className="flex items-center justify-between text-sm text-gray-500 mb-3">
                <span>Duree</span>
                <span>1 mois</span>
              </div>
              <div className="border-t border-gray-200 pt-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-900">Total</span>
                  <span className="text-xl font-bold text-gray-900">
                    {currentPlan.price_monthly.toLocaleString('fr-FR')} FCFA
                  </span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-600">{error}</p>
          )}

          <PurchaseConsent checked={accepted} onChange={setAccepted} />

          <button
            type="submit"
            disabled={loading || !accepted}
            className="w-full py-3.5 px-6 bg-gradient-to-r from-orange-500 to-red-500 text-white font-semibold rounded-xl hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Preparation...' : `Payer ${currentPlan?.price_monthly?.toLocaleString('fr-FR') || ''} FCFA`}
          </button>

          <div className="flex items-center gap-2 justify-center text-xs text-gray-400">
            <Shield className="w-3 h-3" />
            Paiement securise via E-Billing (Airtel Money, Moov Money)
          </div>
        </form>
      </div>
    </div>
  )
}
