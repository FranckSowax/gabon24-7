'use client'

/** Présentation de la veille : notifications dans l'application et e-mail du matin. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Check } from 'lucide-react'
import VeilleShell from '@/components/veille/VeilleShell'
import { useAuth } from '@/contexts/AuthContext'
import { formatPrice, useVeillePlans, veilleApi } from '@/lib/veille'

const START = '/veille-alertes/subscribe'
const button = 'inline-flex items-center justify-center rounded-lg px-6 py-3.5 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2'
const STEPS = [
  { title: 'Installez l’application', text: 'Elle s’ajoute à l’écran d’accueil de votre téléphone, sans passer par un magasin d’applications.' },
  { title: 'Choisissez vos articles', text: 'Votre activité, des mots-clés, une province. Vous voyez tout de suite combien d’articles vous auriez reçus cette semaine.' },
  { title: 'Soyez prévenu', text: 'Une notification à la parution, puis un e-mail chaque matin pour ne rien manquer.' },
]
const FAQ = [
  { q: 'Comment se passe l’essai gratuit ?', a: 'Il dure 24 heures et ne demande aucun paiement. Il suffit d’un compte Gabon Insight. L’essai est possible une fois par personne.' },
  { q: 'Quels articles sont surveillés ?', a: 'Tous ceux que Gabon Insight publie : presse gabonaise en ligne, agences et institutions. Un même titre repris par plusieurs médias n’est envoyé qu’une fois.' },
  { q: 'Quand les notifications arrivent-elles ?', a: 'En général dans les minutes qui suivent la publication sur Gabon Insight, de jour comme de nuit. Pour être tranquille la nuit, utilisez le mode « Ne pas déranger » de votre téléphone.' },
  { q: 'Cela fonctionne-t-il sur iPhone ?', a: 'Oui, une fois l’application ajoutée à l’écran d’accueil. Les étapes sont affichées à l’inscription.' },
  { q: 'Puis-je changer mes choix ?', a: 'Oui, à tout moment depuis « Ma veille » : activités, mots-clés, zone et adresses e-mail.' },
]

export default function Page() {
  const { user } = useAuth()
  const plans = useVeillePlans()
  const [access, setAccess] = useState<{ subscribed: boolean; trialAvailable: boolean } | null>(null)
  const userId = user?.id
  useEffect(() => {
    setAccess(null)
    if (!userId) return
    const controller = new AbortController()
    veilleApi<unknown>('/api/veille/subscription', 'GET', undefined, controller.signal).then((data) => setAccess(data as typeof access)).catch(() => {})
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])
  return (
    <VeilleShell>
      <section className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 py-10 sm:px-6 sm:py-16 md:grid-cols-[1fr_340px]">
          <div>
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-slate-900 sm:text-5xl">L’actualité de votre secteur, dès sa parution</h1>
            <p className="mt-4 max-w-xl text-slate-700 sm:text-lg">Dites-nous votre activité ou vos mots-clés. L’application vous prévient quand un article vous concerne, et un e-mail les rassemble chaque matin.</p>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              {access?.subscribed
                ? <Link href="/veille" className={`${button} bg-orange-700 text-white hover:bg-orange-800`}>Ouvrir ma veille</Link>
                : access && !access.trialAvailable
                  ? <Link href={`${START}?plan=particulier`} className={`${button} bg-orange-700 text-white hover:bg-orange-800`}>Reprendre ma veille</Link>
                  : <Link href={START} className={`${button} bg-orange-700 text-white hover:bg-orange-800`}>Essayer 24 heures</Link>}
            </div>
          </div>
          <div aria-hidden="true" className="rounded-2xl bg-slate-900 p-4 sm:p-6">
            <p className="py-5 text-center text-5xl font-light text-white">09:41</p>
            <div className="flex !flex-nowrap items-start gap-3 rounded-xl bg-white p-3.5">
              <Image src="/icons/icon-192.png" alt="" width={40} height={40} className="flex-shrink-0 rounded-lg" />
              <div className="min-w-0"><p className="text-sm font-bold text-slate-900">Alerte Gabon Insight</p><p className="mt-0.5 text-sm leading-snug text-slate-700">Exemple : un nouveau barrage mis en service dans l’Estuaire</p></div>
            </div>
            <div className="h-16" />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-16 px-4 py-12 sm:px-6 sm:py-16">
        <section aria-labelledby="fonctionnement">
          <h2 id="fonctionnement" className="text-2xl font-bold tracking-tight text-slate-900">Comment ça marche</h2>
          <ol className="mt-6 grid gap-8 md:grid-cols-3">
            {STEPS.map((step, index) => <li key={step.title}><p className="text-lg font-semibold text-slate-900">{index + 1}. {step.title}</p><p className="mt-2 text-slate-700">{step.text}</p></li>)}
          </ol>
        </section>

        <section id="tarifs" aria-labelledby="titre-tarifs" className="scroll-mt-24">
          <h2 id="titre-tarifs" className="text-2xl font-bold tracking-tight text-slate-900">Tarifs</h2>
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {plans.map((plan) => (
              <article key={plan.slug} className="flex flex-col rounded-xl border border-slate-300 p-6">
                <h3 className="text-lg font-semibold text-slate-900">{plan.name}</h3>
                <p className="text-slate-700">{plan.description}</p>
                <p className="mt-4 text-3xl font-bold text-slate-900">{formatPrice(plan.price_monthly)} <span className="mt-1 block text-base font-normal text-slate-700">par mois</span></p>
                <ul className="mt-5 flex-1 space-y-2.5">{plan.features.map((feature) => <li key={feature} className="flex !flex-nowrap items-start gap-2.5 text-slate-800"><Check className="mt-1 h-4 w-4 flex-shrink-0 text-green-700" aria-hidden="true" />{feature}</li>)}</ul>
                <Link href={`${START}?plan=${plan.slug}`} className={`${button} mt-6 border border-slate-900 text-slate-900 hover:bg-slate-900 hover:text-white`}>Choisir {plan.name}</Link>
              </article>
            ))}
          </div>
          <p className="mt-4 text-sm text-slate-700">Paiement par Airtel Money ou Moov Money. Pas de renouvellement automatique.</p>
        </section>

        <section aria-labelledby="questions">
          <h2 id="questions" className="text-2xl font-bold tracking-tight text-slate-900">Questions fréquentes</h2>
          <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
            {FAQ.map((item) => <details key={item.q} className="group py-4"><summary className="cursor-pointer font-semibold text-slate-900">{item.q}</summary><p className="mt-2 max-w-3xl text-slate-700">{item.a}</p></details>)}
          </div>
        </section>
      </div>
    </VeilleShell>
  )
}
