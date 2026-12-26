'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import Footer from '@/components/layout/Footer'
import CvModal from '@/components/business/CvModal'
import { useAuth } from '@/contexts/AuthContext'
import { useServicePrices } from '@/lib/service-prices'
import { CvSummary, deleteWordDocument, listMyCvs } from '@/lib/word-documents'

const STEPS = [
  { title: 'Répondez aux questions', text: 'Votre parcours, le poste visé, vos compétences. Vous pouvez coller une offre d’emploi pour adapter le CV.' },
  { title: "L'IA met en forme", text: 'Elle rédige à partir de vos réponses. Vos employeurs, dates et diplômes sont repris tels quels. Relisez toujours le résultat.' },
  { title: 'Modifiez et téléchargez', text: 'Changez le texte, la couleur, la photo ou le modèle. Récupérez votre CV en Word ou en PDF.' },
]
const button = 'inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-orange-700 text-white font-bold hover:bg-orange-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2'

/** Aperçu décoratif du modèle « Moderne ». */
const Sample = () => (
  <div aria-hidden="true" className="hidden md:grid grid-cols-[32%_1fr] w-64 aspect-[210/297] shrink-0 rounded-lg overflow-hidden bg-white shadow-2xl rotate-2">
    <div className="bg-[#1e3a5f] p-3 space-y-2">
      <div className="w-12 h-12 mx-auto rounded-full bg-white/80 mb-3" />
      {[90, 70, 80, 0, 60, 85, 75, 50].map((w, i) => <div key={i} className="h-1.5 rounded bg-white/50" style={{ width: `${w}%` }} />)}
    </div>
    <div className="p-4 space-y-2">
      <div className="h-3.5 w-4/5 rounded bg-[#1e3a5f]" />
      <div className="h-2 w-1/2 rounded bg-slate-300 !mb-4" />
      {[45, 100, 92, 0, 55, 100, 85, 96, 0, 50, 90, 70].map((w, i) => <div key={i} className={`h-1.5 rounded ${w && w < 60 ? 'bg-[#1e3a5f]/70' : 'bg-slate-200'}`} style={{ width: `${w}%` }} />)}
    </div>
  </div>
)

export default function CvPage() {
  const { user, loading } = useAuth()
  const price = useServicePrices().cv ?? 25
  const [menuOpen, setMenuOpen] = useState(false)
  const [open, setOpen] = useState<{ id?: string } | null>(null)
  const [cvs, setCvs] = useState<CvSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const userId = user?.id

  const refresh = useCallback(async () => {
    try { setCvs(await listMyCvs()); setError(null) } catch { setError("Vos CV n'ont pas pu être chargés.") }
  }, [])
  useEffect(() => {
    setCvs(null)
    if (userId) refresh()
  }, [userId, refresh])

  const remove = async (cv: CvSummary) => {
    if (!window.confirm(`Supprimer définitivement « ${cv.title} »${cv.project_id ? ' ? Il sera aussi retiré de votre projet.' : ' ?'}`)) return
    setDeleting(cv.id)
    try { await deleteWordDocument(cv.id); await refresh() } catch (e) { setError(e instanceof Error ? e.message : "Le CV n'a pas pu être supprimé.") } finally { setDeleting(null) }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header onMobileMenuToggle={() => setMenuOpen(true)} />
      <div className="flex flex-1">
        <Sidebar isMobileOpen={menuOpen} onMobileClose={() => setMenuOpen(false)} />
        <div className="flex-1 lg:ml-64 min-w-0 flex flex-col">
        <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex-1 space-y-10">
          <section className="flex items-center justify-between gap-10 rounded-3xl bg-orange-50 border border-orange-100 p-6 sm:p-10">
            <div className="max-w-xl">
              <h1 className="text-3xl sm:text-4xl font-black text-gray-900 leading-tight">Un CV moderne, prêt à envoyer</h1>
              <p className="mt-4 text-gray-700 sm:text-lg">Répondez à quelques questions. L&apos;IA met en forme votre parcours, vous gardez la main sur chaque mot.</p>
              <div className="mt-6">
                {loading
                  ? <span className={`${button} opacity-60`}><Loader2 className="w-5 h-5 animate-spin" />Chargement</span>
                  : user
                    ? <button type="button" className={button} onClick={() => setOpen({})}><Plus className="w-5 h-5" />Créer mon CV</button>
                    : <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                        <Link href="/auth/signup?redirectTo=/cv" className={button}>Créer un compte gratuit</Link>
                        <Link href="/auth/signin?redirectTo=/cv" className="font-semibold text-orange-800 underline underline-offset-4">J&apos;ai déjà un compte</Link>
                      </div>}
              </div>
              <p className="mt-4 text-sm text-gray-700">{price} crédits par CV. Modifications et téléchargements gratuits. <Link href="/credits" className="underline">Voir les crédits</Link></p>
            </div>
            <Sample />
          </section>

          {user && (
            <section aria-labelledby="mes-cv">
              <h2 id="mes-cv" className="text-xl font-bold text-gray-900 mb-4">Mes CV</h2>
              {error && <p role="alert" className="mb-3 p-3 rounded-lg bg-red-50 text-red-800 text-sm">{error} <button type="button" onClick={refresh} className="underline font-semibold">Réessayer</button></p>}
              {!cvs && !error && <p className="text-gray-600">Chargement…</p>}
              {cvs?.length === 0 && <p className="p-6 rounded-xl border border-dashed border-gray-300 text-gray-600">Vos CV apparaîtront ici. Vous pourrez les modifier quand vous voulez.</p>}
              {!!cvs?.length && (
                <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
                  {cvs.map((cv) => (
                    <li key={cv.id} className="flex items-center gap-3 p-3 sm:p-4">
                      <FileText className="w-5 h-5 shrink-0 text-orange-700" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-gray-900 truncate">{cv.title}</p>
                        <p className="text-xs text-gray-600">Modifié le {new Date(cv.updated_at || cv.created_at).toLocaleDateString('fr-FR')}</p>
                      </div>
                      <button type="button" onClick={() => setOpen({ id: cv.id })} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50"><Pencil className="w-4 h-4" />Ouvrir</button>
                      <button type="button" disabled={deleting === cv.id} onClick={() => remove(cv)} aria-label={`Supprimer ${cv.title}`} className="p-2 rounded-lg text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section aria-labelledby="etapes">
            <h2 id="etapes" className="text-xl font-bold text-gray-900 mb-4">Comment ça marche</h2>
            <ol className="grid sm:grid-cols-3 gap-6">
              {STEPS.map((s, i) => (
                <li key={s.title} className="border-t-2 border-orange-700 pt-4">
                  <h3 className="font-bold text-gray-900">{i + 1}. {s.title}</h3>
                  <p className="mt-1 text-sm text-gray-700">{s.text}</p>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-sm text-gray-600">Votre nom, votre téléphone et votre e-mail ne sont pas transmis à l&apos;IA. Les CV créés ici ne sont visibles que par vous et peuvent être supprimés à tout moment.</p>
          </section>
        </main>
        <Footer />
        </div>
      </div>
      {user && open && (
        <CvModal
          key={open.id || 'nouveau'}
          documentId={open.id}
          onClose={() => setOpen(null)}
          onSaved={() => { refresh(); window.dispatchEvent(new Event('credits-updated')) }}
        />
      )}
    </div>
  )
}
