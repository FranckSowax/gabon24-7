'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowRight, Building2, Download, FileCheck, GraduationCap, Sparkles, TrendingUp } from 'lucide-react'
import { financeApi, PARTNER_TYPES, REFERRALS_OPEN } from '@/lib/financement'

const STEPS = [
  { icon: GraduationCap, title: 'Vous vous formez', desc: 'Des modules courts en gestion, business plan et recherche de financement.' },
  { icon: Sparkles, title: 'Vous montez votre projet', desc: "Business plan, plan d'action et simulation de crédit, avec l'aide de l'IA." },
  ...(REFERRALS_OPEN ? [
    { icon: FileCheck, title: 'Vous nous confiez le dossier', desc: 'Gabon Insight le relit et vous dit quoi compléter.' },
    { icon: Building2, title: 'Nous le présentons', desc: 'Aux banques, microfinances et investisseurs dont les critères correspondent.' },
    { icon: TrendingUp, title: 'Vous suivez les réponses', desc: 'Vous voyez à qui le dossier est présenté et où il en est. Le financeur décide.' },
  ] : [
    { icon: FileCheck, title: 'Vous vérifiez le dossier', desc: 'Le Score Financement montre ce qu\'il reste à renforcer.' },
    { icon: Download, title: 'Vous le téléchargez', desc: 'Un PDF complet : projet, chiffres, simulation et plan d\'action.' },
    { icon: Building2, title: 'Vous le remettez', desc: 'À la banque, à la microfinance ou à l\'investisseur de votre choix. Le financeur décide.' },
  ]),
]

const FAQ = [
  { q: 'Gabon Insight prête-t-il de l\'argent ?', a: REFERRALS_OPEN
    ? 'Non. Nous préparons votre dossier et le présentons à des financeurs. L\'accord, le taux et les garanties dépendent d\'eux.'
    : 'Non. Nos outils vous aident à préparer votre dossier. L\'accord, le taux et les garanties dépendent du financeur que vous choisissez.' },
  { q: 'Mon financement est-il garanti ?', a: 'Non. Un dossier clair augmente vos chances, mais chaque financeur reste libre de sa décision.' },
  { q: 'Qui voit mon dossier ?', a: REFERRALS_OPEN
    ? 'L\'équipe Gabon Insight, puis les financeurs à qui nous le présentons avec votre accord. Vous pouvez le retirer à tout moment.'
    : 'Les personnes à qui vous le remettez. Gabon Insight ne le transmet à aucun financeur.' },
]

export default function ProgrammeEntrepreneurPage() {
  // Seuls les financeurs qui ont accepté d'être cités sont renvoyés ; la section reste masquée sinon.
  const [partners, setPartners] = useState<{ name: string; type: string }[]>([])
  useEffect(() => {
    if (!REFERRALS_OPEN) return
    financeApi<{ partners: { name: string; type: string }[] }>('/partners').then(r => setPartners(r.partners)).catch(() => {})
  }, [])

  return (
    <div className="min-h-screen bg-slate-50">
      {/* HERO */}
      <section className="relative overflow-hidden text-white">
        <video src="/covers/formations/hero.mp4" autoPlay muted loop playsInline preload="metadata"
          className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-br from-[#4d553e]/90 via-[#697357]/85 to-[#3a4030]/95 pointer-events-none" />
        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-16 sm:py-24 text-center">
          <p className="font-bold text-white/90 mb-4">Gabon Insight Project</p>
          <h1 className="text-3xl sm:text-5xl font-black leading-tight max-w-3xl mx-auto">
            {REFERRALS_OPEN
              ? <>Un dossier solide, présenté aux <span className="text-amber-300">bons financeurs</span></>
              : <>Un dossier solide pour <span className="text-amber-300">convaincre un financeur</span></>}
          </h1>
          <p className="mt-4 text-white/85 text-lg max-w-2xl mx-auto">
            {REFERRALS_OPEN
              ? 'Vous préparez votre projet avec nos outils. Gabon Insight relit votre dossier et le présente aux banques, microfinances et investisseurs de son portefeuille.'
              : 'Formez-vous, montez votre projet et téléchargez un dossier complet, prêt à remettre à une banque, une microfinance ou un investisseur.'}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/formations?src=programme-entrepreneur"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-amber-300 text-[#3a4030] font-bold hover:bg-amber-200 transition-colors shadow-lg">
              <GraduationCap className="w-5 h-5" /> Commencer la formation
            </Link>
            <Link href="/business/mes-projets"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white/15 backdrop-blur font-semibold hover:bg-white/25 transition-colors">
              Préparer mon dossier <ArrowRight className="w-5 h-5" />
            </Link>
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 text-center">Comment ça marche</h2>
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mt-8">
          {STEPS.map(({ icon: Icon, title, desc }, i) => (
            <li key={title} className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="flex items-center gap-3 mb-2">
                <span className="w-9 h-9 rounded-xl bg-[#697357] text-white font-bold flex items-center justify-center">{i + 1}</span>
                <Icon className="w-5 h-5 text-[#697357]" />
              </div>
              <h3 className="font-bold text-slate-900">{title}</h3>
              <p className="text-sm text-slate-600 mt-1">{desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {partners.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-14">
          <h2 className="text-2xl font-black text-slate-900 text-center">Ils étudient nos dossiers</h2>
          <ul className="flex flex-wrap justify-center gap-3 mt-6">
            {partners.map(p => (
              <li key={p.name} className="bg-white border border-slate-200 rounded-xl px-5 py-3 text-center">
                <span className="block font-bold text-slate-900">{p.name}</span>
                <span className="text-sm text-slate-500">{PARTNER_TYPES[p.type]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border-y border-slate-200">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 text-center mb-8">Bon à savoir</h2>
          <dl className="space-y-6">
            {FAQ.map(f => (
              <div key={f.q}>
                <dt className="font-bold text-slate-900">{f.q}</dt>
                <dd className="text-slate-600 mt-1">{f.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* CTA FINAL */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900">Prêt à préparer votre financement ?</h2>
        <p className="text-slate-600 mt-2">Commencez par la formation ou allez directement à votre projet.</p>
        <Link href="/formations?src=programme-entrepreneur"
          className="mt-6 inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-[#697357] hover:bg-[#4d553e] text-white font-bold transition-colors">
          Commencer <ArrowRight className="w-5 h-5" />
        </Link>
      </section>
    </div>
  )
}
