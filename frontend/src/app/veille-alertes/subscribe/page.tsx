'use client'

/** Inscription : installer l'application, choisir ses articles, puis essayer ou s'abonner. */
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import PurchaseConsent from '@/components/legal/PurchaseConsent'
import AlertFields from '@/components/veille/AlertFields'
import DeviceSetup from '@/components/veille/DeviceSetup'
import VeilleShell from '@/components/veille/VeilleShell'
import { useAuth } from '@/contexts/AuthContext'
import { goToPayment } from '@/lib/payment'
import { EMPTY_ALERT, formatPrice, isChosen, readDraft, saveDraft, useVeillePlans, VeilleAlert, veilleApi } from '@/lib/veille'

interface Status { subscribed: boolean; trialAvailable: boolean; subscription: { status: string } | null }
const TRIAL = 'essai'
const INCLUDED = 'comprise'
const HERE = '/veille-alertes/subscribe'

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <section className="py-8" aria-labelledby={`etape-${number}`}>
      <h2 id={`etape-${number}`} className="mb-5 text-xl font-bold text-slate-900">{number}. {title}</h2>
      {children}
    </section>
  )
}

function Subscribe() {
  const router = useRouter()
  const { user, loading } = useAuth()
  const requested = useSearchParams()?.get('plan')
  const plans = useVeillePlans()
  const [alert, setAlert] = useState<VeilleAlert>(EMPTY_ALERT)
  const [offer, setOffer] = useState(requested || TRIAL)
  const [status, setStatus] = useState<Status | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { const draft = readDraft(); if (draft) setAlert(draft) }, [])
  const change = (next: VeilleAlert) => { setAlert(next); saveDraft(next) }

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    veilleApi<unknown>('/api/veille/subscription', 'GET', undefined, controller.signal).then((d) => setStatus(d as Status)).catch(() => {})
    return () => controller.abort()
  }, [user])

  // Abonné Professionnel : l'offre Essentiel est déjà payée, il n'y a ni essai ni achat à proposer.
  const included = status?.subscription?.status === 'included'
  const trialOpen = !included && (!status || status.trialAvailable)
  const selected = included && (offer === TRIAL || offer === 'particulier') ? INCLUDED : offer === TRIAL && !trialOpen ? 'particulier' : offer
  const free = selected === TRIAL || selected === INCLUDED
  const plan = plans.find((item) => item.slug === selected)
  const max = free ? 3 : plan?.max_keywords_per_alert ?? 3
  const tooMany = max !== -1 && (alert.keywords.length > max || alert.categories.length > max)
  const renewing = Boolean(status?.subscribed)

  const submit = async () => {
    setBusy(true); setError('')
    try {
      if (free) {
        if (included) await veilleApi('/api/alerts/create', 'POST', { ...alert })
        else await veilleApi('/api/veille/trial', 'POST', { alert })
        saveDraft(null)
        router.push('/veille')
      } else {
        const payment = await veilleApi<{ reference: string; payment_url?: string }>('/api/veille/subscribe', 'POST', { planSlug: selected, alert })
        goToPayment(payment, 'veille')
      }
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  const back = encodeURIComponent(requested ? `${HERE}?plan=${requested}` : HERE)
  const offers = [
    ...(trialOpen ? [{ slug: TRIAL, name: 'Essai gratuit', price: '24 heures, sans paiement' }] : []),
    ...(included ? [{ slug: INCLUDED, name: 'Veille Essentiel', price: 'Comprise dans votre abonnement' }] : []),
    ...plans.filter((item) => !included || item.slug !== 'particulier').map((item) => ({ slug: item.slug, name: item.name, price: `${formatPrice(item.price_monthly)} par mois` })),
  ]

  return (
    <div className="mx-auto max-w-2xl divide-y divide-slate-200 px-4 py-8 sm:px-6 sm:py-12">
      <div className="pb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Créez votre veille</h1>
        <p className="mt-2 text-slate-700">Trois étapes, et seuls les articles qui vous concernent arrivent sur votre téléphone.</p>
      </div>
      <Step number={1} title="Installez l’application"><DeviceSetup signedIn={Boolean(user)} /></Step>
      <Step number={2} title="Choisissez vos articles"><AlertFields value={alert} onChange={change} max={max} /></Step>
      <Step number={3} title="Démarrez">
        {!isChosen(alert) && <p className="mb-5 text-slate-700">Choisissez d’abord au moins une activité ou un mot-clé.</p>}
        {status && !status.trialAvailable && !renewing && <p className="mb-5 rounded-lg bg-slate-100 p-4 text-slate-800">Vous avez déjà utilisé votre essai gratuit. Choisissez une offre pour reprendre votre veille.</p>}
        {status?.subscription?.status === 'trial' && <p className="mb-5 rounded-lg bg-slate-100 p-4 text-slate-800">Votre essai est en cours. <Link href="/veille" className="font-semibold text-orange-800 underline underline-offset-4">Ouvrir ma veille</Link></p>}
        <fieldset className="space-y-3">
          <legend className="sr-only">Offre</legend>
          {offers.map((item) => (
            <label key={item.slug} className={`flex !flex-nowrap cursor-pointer items-center gap-3 rounded-lg border p-4 ${selected === item.slug ? 'border-orange-700 bg-orange-50' : 'border-slate-300'}`}>
              <input type="radio" name="offre" checked={selected === item.slug} onChange={() => setOffer(item.slug)} className="h-4 w-4 flex-shrink-0 accent-orange-700" />
              <span className="flex-1 font-medium text-slate-900">{item.name}</span><span className="text-right text-slate-700">{item.price}</span>
            </label>
          ))}
        </fieldset>
        {tooMany && <p role="alert" className="mt-4 text-sm text-red-700">Cette offre permet {max} activités et {max} mots-clés. Retirez-en ou choisissez une offre supérieure.</p>}
        {renewing && !free && <p className="mt-4 text-sm text-slate-700">Votre veille actuelle est conservée. Vous pourrez la modifier à tout moment.</p>}
        {!user ? (
          <div className="mt-6">
            <p className="text-slate-700">Vos choix sont gardés pendant que vous créez votre compte.</p>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Link aria-disabled={loading} href={`/auth/signup?redirectTo=${back}`} className="rounded-lg bg-orange-700 px-6 py-3.5 font-semibold text-white hover:bg-orange-800">Créer un compte gratuit</Link>
              <Link href={`/auth/signin?redirectTo=${back}`} className="font-semibold text-orange-800 underline underline-offset-4">J’ai déjà un compte</Link>
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {!free && <PurchaseConsent checked={accepted} onChange={setAccepted} />}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button type="button" onClick={submit} disabled={busy || !isChosen(alert) || tooMany || (!free && (!accepted || !plan))} className="w-full rounded-lg bg-orange-700 px-6 py-3.5 font-semibold text-white hover:bg-orange-800 disabled:opacity-50">
              {busy ? 'Un instant…' : selected === TRIAL ? 'Démarrer mon essai gratuit' : selected === INCLUDED ? 'Créer ma veille' : `Payer ${plan ? formatPrice(plan.price_monthly) : ''}`}
            </button>
            <p className="text-sm text-slate-700">Le récapitulatif du matin sera envoyé à {user.email}.{!free && ' Paiement par Airtel Money ou Moov Money, sans renouvellement automatique.'}</p>
          </div>
        )}
      </Step>
    </div>
  )
}

export default function Page() {
  return <VeilleShell><Suspense fallback={<div className="min-h-[60vh]" />}><Subscribe /></Suspense></VeilleShell>
}
