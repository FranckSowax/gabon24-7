'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Download, FileText, Loader2, RefreshCw, Send } from 'lucide-react'
import Sidebar from '@/components/layout/Sidebar'
import Header from '@/components/layout/Header'
import FinanceBackdrop from '@/components/financement/FinanceBackdrop'
import FinanceScoreBadge from '@/components/financement/FinanceScoreBadge'
import FinanceMentorChat from '@/components/financement/FinanceMentorChat'
import FinanceSimulator from '@/components/financement/FinanceSimulator'
import { API, financeApi, formatFcfa, REFERRAL_STATUS, REFERRALS_OPEN, type ReferralStatus } from '@/lib/financement'

type Status = 'draft' | 'submitted' | 'in_review' | 'accepted' | 'rejected'
interface Submission {
  id: string
  project_id: string
  status: Status
  reference: string | null
  admin_notes: string | null
  submitted_at: string | null
  consent_at: string | null
  financeurs?: { nom: string; status: ReferralStatus; sent_at: string }[]
}
interface Simulation {
  montant_demande: number
  apport_personnel: number
  apport_pct: number
  duree_mois: number
  taux_annuel: number
  mensualite: number
}

const STATUS: Record<Status, { title: string; text: string; tone: string }> = {
  submitted: { title: 'Dossier reçu', text: 'Gabon Insight le relit avant de le présenter à des financeurs.', tone: 'bg-blue-50 border-blue-200' },
  in_review: { title: 'Dossier en cours d\'examen', text: 'Votre dossier est suivi par Gabon Insight. Vous serez prévenu de chaque avancée.', tone: 'bg-amber-50 border-amber-200' },
  accepted: { title: 'Un financeur a donné son accord', text: 'Gabon Insight vous contacte pour la suite.', tone: 'bg-emerald-50 border-emerald-200' },
  rejected: { title: 'Dossier à compléter', text: 'Corrigez les points ci-dessous, puis confiez-nous le dossier à nouveau.', tone: 'bg-rose-50 border-rose-200' },
  draft: { title: 'Accord retiré', text: 'Votre dossier n\'est plus présenté. Vous pouvez nous le confier à nouveau quand vous voulez.', tone: 'bg-slate-50 border-slate-200' },
}

export default function DossierFinancementPage() {
  const router = useRouter()
  const projectId = String(useParams()?.id || '')
  const [menuOpen, setMenuOpen] = useState(false)
  const [score, setScore] = useState<any>(null)
  const [simulation, setSimulation] = useState<Simulation | null>(null)
  const [submission, setSubmission] = useState<Submission | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [s, subs] = await Promise.all([
        financeApi(`/my-score?project_id=${projectId}`),
        financeApi<{ submissions: Submission[] }>('/my-submissions'),
      ])
      setScore(s.score)
      setSimulation(s.simulation)
      setSubmission(subs.submissions.find(x => x.project_id === projectId) || null)
      setError(null)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoaded(true)
    }
  }, [projectId])
  useEffect(() => { if (projectId) load() }, [projectId, load])

  // Le PDF reflète la dernière simulation : on le régénère quand elle change.
  const buildPdf = useCallback(async () => {
    setPdfLoading(true)
    try {
      const { supabase } = await import('@/lib/auth')
      const { data } = await supabase.auth.getSession()
      const res = await fetch(`${API}/api/financement/generate-dossier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({ project_id: projectId }),
      })
      if (!res.ok) throw new Error()
      setPdfUrl(URL.createObjectURL(await res.blob()))
    } catch {
      setPdfUrl(null)
    } finally {
      setPdfLoading(false)
    }
  }, [projectId])
  useEffect(() => { if (projectId) buildPdf() }, [projectId, buildPdf])
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl) }, [pdfUrl])

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await load()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const submit = () => act(async () => {
    await financeApi('/submit-full', { method: 'POST', body: { project_id: projectId, consent } })
    setConsent(false)
  })
  const withdraw = () => {
    if (!submission || !confirm('Retirer votre accord ? Les financeurs ne pourront plus ouvrir votre dossier.')) return
    act(() => financeApi(`/my-submissions/${submission.id}/withdraw`, { method: 'POST' }))
  }

  // Fermé : un dossier confié auparavant reste visible, mais n'empêche plus de modifier et télécharger.
  const entrusted = REFERRALS_OPEN && !!submission && ['submitted', 'in_review', 'accepted'].includes(submission.status)
  const meta = submission && STATUS[submission.status]

  return (
    <div className="min-h-screen relative">
      <FinanceBackdrop />
      <div className="relative z-10 text-slate-900">
        <Header onMobileMenuToggle={() => setMenuOpen(true)} />
        <div className="flex">
          <Sidebar isMobileOpen={menuOpen} onMobileClose={() => setMenuOpen(false)} />
          <div className="flex-1 lg:ml-64 min-w-0">
          <main className="px-3 sm:px-4 lg:px-8 py-5 sm:py-7">
            <button onClick={() => router.push('/business/mes-projets')} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 mb-4">
              <ArrowLeft className="w-4 h-4" /> Retour à mes projets
            </button>

            <div className="mb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#697357]">Gabon Insight Project</p>
                <h1 className="text-2xl sm:text-3xl font-bold">Votre dossier de financement</h1>
                <p className="text-sm text-slate-600 mt-1 max-w-xl">
                  {REFERRALS_OPEN
                    ? 'Vérifiez-le, puis confiez-le à Gabon Insight. Nous le présentons aux banques, microfinances et investisseurs adaptés à votre projet.'
                    : 'Enregistrez vos chiffres, vérifiez le document, puis téléchargez-le pour le remettre à la banque, à la microfinance ou à l\'investisseur de votre choix.'}
                </p>
              </div>
              {score && <FinanceScoreBadge score={score.score} color={score.color} size="lg" breakdown={score.breakdown} showBreakdown />}
            </div>

            {error && <p role="alert" className="mb-5 px-4 py-3 rounded-xl border bg-rose-50 border-rose-200 text-rose-800 text-sm">{error}</p>}

            {submission && meta && (REFERRALS_OPEN || submission.consent_at) && (
              <section className={`mb-5 border rounded-2xl p-5 text-sm ${meta.tone}`}>
                <h2 className="font-bold text-base flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-[#697357]" /> {meta.title}</h2>
                <p className="text-slate-700 mt-1">{REFERRALS_OPEN ? meta.text : 'La présentation aux financeurs est suspendue : votre dossier n\'est transmis à personne.'}</p>
                {submission.admin_notes && <p className="mt-2 text-slate-800"><b>Message de Gabon Insight :</b> {submission.admin_notes}</p>}
                <p className="text-slate-500 mt-2">
                  Référence {submission.reference || submission.id.slice(0, 8).toUpperCase()}
                  {submission.submitted_at && ` · confié le ${new Date(submission.submitted_at).toLocaleDateString('fr-FR')}`}
                </p>
                {!!submission.financeurs?.length && (
                  <div className="mt-4">
                    <h3 className="font-semibold mb-2">Présenté à</h3>
                    <ul className="space-y-2">
                      {submission.financeurs.map((f, i) => (
                        <li key={i} className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <span className="font-medium flex-1">{f.nom}</span>
                          <span className="text-slate-500">{new Date(f.sent_at).toLocaleDateString('fr-FR')}</span>
                          <span className={`text-xs border rounded-md px-2 py-0.5 ${REFERRAL_STATUS[f.status].chip}`}>{REFERRAL_STATUS[f.status].label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {submission.consent_at && (
                  <button onClick={withdraw} disabled={busy} className="mt-4 text-slate-600 underline">Retirer mon accord</button>
                )}
              </section>
            )}

            <div className="grid lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 space-y-5">
                {!entrusted && loaded && (
                  <section>
                    <h2 className="font-bold mb-1">1. Votre besoin</h2>
                    <p className="text-sm text-slate-600 mb-3">
                      {simulation
                        ? `Enregistré : projet de ${formatFcfa(simulation.montant_demande)}, crédit sur ${simulation.duree_mois} mois, avec ${Math.round(simulation.apport_pct)} % d'apport.`
                        : 'Réglez le coût du projet, l\'apport et la durée, puis enregistrez : ces chiffres iront dans votre dossier.'}
                    </p>
                    <FinanceSimulator
                      projectId={projectId}
                      persist
                      initialType="entreprise"
                      initialMontant={simulation?.montant_demande}
                      initialApportPct={simulation?.apport_pct}
                      initialDureeMois={simulation?.duree_mois}
                      onSaved={() => { load(); buildPdf() }}
                    />
                  </section>
                )}

                <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                    <h2 className="font-bold text-sm flex items-center gap-2"><FileText className="w-4 h-4 text-[#697357]" /> {entrusted ? '' : '2. '}Aperçu du dossier</h2>
                    {pdfUrl && (
                      <a href={pdfUrl} download={`dossier-financement-${projectId.slice(0, 8)}.pdf`} className="inline-flex items-center gap-1.5 text-sm text-[#4d553e] font-semibold">
                        <Download className="w-4 h-4" /> Télécharger
                      </a>
                    )}
                  </div>
                  {pdfLoading ? (
                    <p className="flex items-center justify-center gap-2 py-24 text-slate-600 text-sm"><Loader2 className="w-5 h-5 animate-spin" /> Création du PDF…</p>
                  ) : pdfUrl ? (
                    <iframe src={pdfUrl} title="Aperçu du dossier de financement" className="w-full h-[70vh] bg-white border-0" />
                  ) : (
                    <div className="py-24 text-center text-sm text-slate-600">
                      <p>Le PDF n&apos;a pas pu être créé.</p>
                      <button onClick={buildPdf} className="mt-3 inline-flex items-center gap-1.5 underline"><RefreshCw className="w-4 h-4" /> Réessayer</button>
                    </div>
                  )}
                </section>
              </div>

              {!REFERRALS_OPEN && loaded && (
                <section className="bg-white border-2 border-[#8a9576] rounded-2xl p-5 h-fit lg:sticky lg:top-24">
                  <h2 className="font-bold mb-3">3. Télécharger et remettre</h2>
                  <ul className="space-y-2 text-sm mb-4">
                    <Check ok={!!simulation} label="Simulation enregistrée" />
                    <Check ok={(score?.score || 0) >= 70} label="Score Financement de 70 ou plus (conseillé)" />
                  </ul>
                  {pdfUrl && simulation ? (
                    <a href={pdfUrl} download={`dossier-financement-${projectId.slice(0, 8)}.pdf`}
                      className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-white bg-[#697357] hover:bg-[#4d553e]">
                      <Download className="w-4 h-4" /> Télécharger mon dossier
                    </a>
                  ) : (
                    <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">
                      {simulation ? 'Le PDF se prépare.' : 'Enregistrez d\'abord votre simulation : elle fixe le montant demandé.'}
                    </p>
                  )}
                  <p className="text-sm text-slate-600 mt-4">
                    Joignez les pièces que le financeur demande : souvent une pièce d&apos;identité, le RCCM, un RIB et des devis.
                  </p>
                  <p className="text-xs text-slate-500 mt-3">
                    Vous remettez le dossier vous-même. Gabon Insight ne le transmet à personne et ne garantit pas un financement.
                  </p>
                </section>
              )}

              {REFERRALS_OPEN && !entrusted && loaded && (
                <section className="bg-white border-2 border-[#8a9576] rounded-2xl p-5 h-fit lg:sticky lg:top-24">
                  <h2 className="font-bold mb-3">3. Confier mon dossier</h2>
                  <ul className="space-y-2 text-sm mb-4">
                    <Check ok={!!simulation} label="Simulation enregistrée (obligatoire)" />
                    <Check ok={(score?.score || 0) >= 70} label="Score Financement de 70 ou plus (conseillé)" />
                  </ul>
                  <button onClick={() => router.push(`/business/preparer-dossier?projectId=${projectId}`)} className="text-sm text-[#4d553e] underline mb-4">
                    Ajouter mes pièces justificatives
                  </button>
                  <label className="grid grid-cols-[auto_1fr] items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={consent} onChange={e => setConsent(e.target.checked)} />
                    <span>
                      J&apos;autorise Gabon Insight à présenter ce dossier (projet, chiffres, business plan, plan d&apos;action,
                      devis et RCCM) aux financeurs de son portefeuille. Ma pièce d&apos;identité et mon RIB
                      ne sont pas dans le lien envoyé. Je peux retirer mon accord à tout moment.
                    </span>
                  </label>
                  <button
                    onClick={submit}
                    disabled={!consent || !simulation || busy}
                    className="mt-4 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-white bg-[#697357] hover:bg-[#4d553e] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Confier mon dossier
                  </button>
                  <p className="text-xs text-slate-500 mt-3">
                    Le financeur décide seul de son accord et de ses conditions. Gabon Insight ne garantit pas un financement.
                  </p>
                </section>
              )}
            </div>
          </main>
          </div>
        </div>
        <FinanceMentorChat projectContext={{ project_id: projectId, score: score?.score }} />
      </div>
    </div>
  )
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2">
      {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <span className="w-4 h-4 rounded-full border border-slate-400 shrink-0" />}
      <span>{label}</span>
    </li>
  )
}
