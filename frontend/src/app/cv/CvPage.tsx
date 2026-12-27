'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, Plus } from 'lucide-react'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import Footer from '@/components/layout/Footer'
import { CvSheet, Fit, SAMPLE, TemplatePicker } from '@/components/business/CvPreview'
import MyCvs, { OpenCv } from '@/components/business/MyCvs'
import { useAuth } from '@/contexts/AuthContext'
import { useServicePrices } from '@/lib/service-prices'

const STEPS = [
  { title: 'Répondez aux questions', text: 'Votre parcours, le poste visé, vos compétences. Vous pouvez coller une offre d’emploi pour adapter le CV.' },
  { title: "L'IA rédige et reformule", text: "Elle met en forme vos réponses, puis reformule chaque texte à la demande. Employeurs, dates et diplômes sont repris tels quels. Relisez toujours le résultat." },
  { title: 'Modifiez et téléchargez', text: 'Changez le texte, la couleur, la photo ou le modèle. Récupérez votre CV en Word ou en PDF.' },
]
const COLORS = [['#1e3a5f', 'Bleu nuit'], ['#1f2937', 'Anthracite'], ['#166534', 'Vert'], ['#7c2d12', 'Terre'], ['#6b21a8', 'Violet']]
const button = 'inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-orange-700 text-white font-semibold hover:bg-orange-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2'

export default function CvPage() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const price = useServicePrices().cv ?? 25
  const [menuOpen, setMenuOpen] = useState(false)
  const [open, setOpen] = useState<OpenCv>(null)
  const [color, setColor] = useState(COLORS[0][0])

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <Header onMobileMenuToggle={() => setMenuOpen(true)} />
      <div className="flex flex-1">
        <Sidebar isMobileOpen={menuOpen} onMobileClose={() => setMenuOpen(false)} />
        <div className="flex-1 lg:ml-64 min-w-0 flex flex-col">
          <main className="flex-1">
            <section className="bg-slate-50 border-b border-slate-200 overflow-hidden">
              <div className="max-w-5xl mx-auto px-4 sm:px-6 grid md:grid-cols-[1fr_340px] gap-10 items-center">
                <div className="py-10 sm:py-16 max-w-xl">
                  <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight">Un CV professionnel, prêt à envoyer</h1>
                  <p className="mt-4 text-slate-700 sm:text-lg">Répondez à quelques questions. L&apos;IA rédige et reformule, vous gardez la main sur chaque mot.</p>
                  <div className="mt-7">
                    {loading
                      ? <span className={`${button} opacity-60`}><Loader2 className="w-5 h-5 animate-spin" />Chargement</span>
                      : user
                        ? <button type="button" className={button} onClick={() => setOpen({})}><Plus className="w-5 h-5" />Créer mon CV</button>
                        : <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                            <Link href="/auth/signup?redirectTo=/cv" className={button}>Créer un compte gratuit</Link>
                            <Link href="/auth/signin?redirectTo=/cv" className="font-semibold text-orange-800 underline underline-offset-4">J&apos;ai déjà un compte</Link>
                          </div>}
                  </div>
                  <p className="mt-4 text-sm text-slate-700">{price} crédits par CV. Modifications, reformulations et téléchargements compris. <Link href="/credits" className="underline">Voir les crédits</Link></p>
                </div>
                <div aria-hidden="true" className="hidden md:block self-end h-[400px] overflow-hidden rounded-t-lg shadow-2xl ring-1 ring-slate-200">
                  <Fit><CvSheet d={{ ...SAMPLE, color }} image={null} /></Fit>
                </div>
              </div>
            </section>

            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-14">
              {user && (
                <section aria-labelledby="mes-cv">
                  <h2 id="mes-cv" className="text-2xl font-bold tracking-tight text-slate-900 mb-4">Mes CV</h2>
                  <MyCvs userId={user.id} open={open} setOpen={setOpen} />
                </section>
              )}

              <section aria-labelledby="modeles">
                <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
                  <h2 id="modeles" className="text-2xl font-bold tracking-tight text-slate-900">Choisissez un modèle</h2>
                  <div className="flex gap-2" role="group" aria-label="Couleur des modèles">
                    {COLORS.map(([c, name]) => <button key={c} type="button" aria-label={name} aria-pressed={color === c} onClick={() => setColor(c)} style={{ backgroundColor: c }} className={`w-8 h-8 rounded-full ring-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 ${color === c ? 'ring-2 ring-slate-900' : ''}`} />)}
                  </div>
                </div>
                <TemplatePicker color={color} className="grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-8" onChange={(template) => (user ? setOpen({ template, color }) : router.push('/auth/signup?redirectTo=/cv'))} />
              </section>

              <section aria-labelledby="etapes">
                <h2 id="etapes" className="text-2xl font-bold tracking-tight text-slate-900 mb-6">Comment ça marche</h2>
                <ol className="grid sm:grid-cols-3 gap-8">
                  {STEPS.map((s, i) => (
                    <li key={s.title} className="border-t border-slate-300 pt-4">
                      <h3 className="font-semibold text-slate-900">{i + 1}. {s.title}</h3>
                      <p className="mt-1 text-sm text-slate-700">{s.text}</p>
                    </li>
                  ))}
                </ol>
                <p className="mt-8 text-sm text-slate-600">Votre nom, votre téléphone et votre e-mail ne sont pas transmis à l&apos;IA. Vos CV sont rangés dans <Link href="/mon-profil?tab=documents" className="underline">Mon profil, onglet Mes documents</Link>. Ceux créés ici ne sont visibles que par vous et vous pouvez les supprimer à tout moment.</p>
              </section>
            </div>
          </main>
          <Footer />
        </div>
      </div>
    </div>
  )
}
