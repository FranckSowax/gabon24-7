'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Download, FileText, Loader2 } from 'lucide-react'
import { API, financeApi, formatFcfa, REFERRAL_STATUS, type ReferralStatus } from '@/lib/financement'

interface Dossier {
  financeur: string
  reference: string
  titre: string
  financement: number | null
  rubriques: { titre: string; champs: { label: string; value: string | null; on_request: boolean }[] }[]
  pieces: { label: string; required: boolean; on_request: boolean; files: { file_name: string | null; url: string }[] }[]
  status: ReferralStatus
  reponse_message: string | null
  expire_le: string
}

const ANSWERS = [
  { value: 'interested', label: 'Le dossier nous intéresse' },
  { value: 'info_requested', label: 'Il nous faut des compléments' },
  { value: 'declined', label: 'Nous ne donnons pas suite' },
]

export default function FinanceurPage() {
  const token = String(useParams()?.token || '')
  const [dossier, setDossier] = useState<Dossier | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [answer, setAnswer] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const { dossier: d } = await financeApi<{ dossier: Dossier }>(`/financeur/${token}`)
      setDossier(d)
      if (ANSWERS.some(a => a.value === d.status)) setAnswer(d.status)
      setMessage(d.reponse_message || '')
    } catch (e: any) {
      setError(e.message)
    }
  }, [token])
  useEffect(() => { load() }, [load])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSending(true)
    setFormError(null)
    setSent(false)
    try {
      await financeApi(`/financeur/${token}/reponse`, { method: 'POST', body: { answer, message } })
      setSent(true)
      await load()
    } catch (err: any) {
      setFormError(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-[#4d553e] text-white">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" className="w-10 h-10 rounded-lg" />
          <div>
            <p className="font-bold leading-tight">Gabon Insight Project</p>
            <p className="text-sm text-white/80">Dossier confidentiel{dossier ? ` pour ${dossier.financeur}` : ''}</p>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8">
        {error && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <h1 className="text-xl font-bold mb-2">Ce dossier n&apos;est pas accessible</h1>
            <p className="text-slate-600">{error}</p>
            <p className="text-slate-600 mt-2">Demandez un nouveau lien à votre contact chez Gabon Insight.</p>
          </div>
        )}
        {!dossier && !error && <Loader2 className="w-6 h-6 animate-spin mx-auto my-20 text-slate-400" />}

        {dossier && (
          <>
            <p className="text-sm text-slate-500">Référence {dossier.reference}</p>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1 mb-6">{dossier.titre}</h1>

            <p className="mb-6">Financement demandé : <b>{formatFcfa(dossier.financement)}</b></p>

            {dossier.rubriques.map(r => (
              <section key={r.titre} className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
                <h2 className="font-bold mb-3">{r.titre}</h2>
                <dl className="space-y-3">
                  {r.champs.map(c => (
                    <div key={c.label} className="sm:grid sm:grid-cols-[200px_1fr] sm:gap-4">
                      <dt className="text-sm text-slate-500">{c.label}</dt>
                      <dd className={`whitespace-pre-wrap ${c.value ? '' : 'text-slate-500'}`}>
                        {c.value || (c.on_request ? 'Sur demande auprès de Gabon Insight' : 'Non renseigné')}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}

            <section className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
              <h2 className="font-bold mb-3">Documents</h2>
              <ul className="space-y-2">
                <li>
                  <a href={`${API}/api/financement/financeur/${token}/dossier.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-[#4d553e] font-semibold underline">
                    <Download className="w-4 h-4" /> Dossier complet (PDF)
                  </a>
                </li>
                {dossier.pieces.map(p => (
                  <li key={p.label} className="flex flex-wrap items-center gap-x-2">
                    <FileText className="w-4 h-4 text-slate-500" aria-hidden /> {p.label} :
                    {p.files.map((f, i) => (
                      <a key={i} href={f.url} target="_blank" rel="noreferrer" className="text-[#4d553e] underline">{f.file_name || 'ouvrir'}</a>
                    ))}
                    {!p.files.length && <span className="text-slate-500">{p.on_request ? 'sur demande' : p.required ? 'manquante' : 'non fournie'}</span>}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-slate-500 mt-3">Les éléments « sur demande » sont personnels : le porteur choisit de les partager. Demandez-les à Gabon Insight.</p>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <h2 className="font-bold mb-3">Votre réponse</h2>
              {dossier.status === 'accepted' ? (
                <p className="text-slate-700">{REFERRAL_STATUS.accepted.label} enregistré. Gabon Insight vous contacte pour la suite.</p>
              ) : (
                <form onSubmit={submit}>
                  <fieldset className="space-y-2">
                    <legend className="sr-only">Votre réponse</legend>
                    {ANSWERS.map(a => (
                      <label key={a.value} className="flex items-center gap-2">
                        <input type="radio" name="answer" value={a.value} checked={answer === a.value} onChange={() => setAnswer(a.value)} /> {a.label}
                      </label>
                    ))}
                  </fieldset>
                  <label className="block mt-4">
                    <span className="block text-sm font-medium mb-1">Précisions (facultatif)</span>
                    <textarea rows={4} maxLength={2000} value={message} onChange={e => setMessage(e.target.value)} className="w-full border border-slate-300 rounded-lg px-3 py-2" />
                  </label>
                  {formError && <p role="alert" className="text-rose-700 text-sm mt-2">{formError}</p>}
                  {sent && <p role="status" className="text-emerald-700 text-sm mt-2">Réponse enregistrée. Merci, Gabon Insight revient vers vous.</p>}
                  <button disabled={!answer || sending} className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#697357] hover:bg-[#4d553e] disabled:opacity-50 text-white font-semibold">
                    {sending && <Loader2 className="w-4 h-4 animate-spin" />} Envoyer la réponse
                  </button>
                </form>
              )}
            </section>
            <p className="text-sm text-slate-500 mt-6">
              Dossier préparé par le porteur avec Gabon Insight. Les chiffres sont ceux du porteur et restent à vérifier.
              Lien valable jusqu&apos;au {new Date(dossier.expire_le).toLocaleDateString('fr-FR')}, à ne pas transférer.
            </p>
          </>
        )}
      </main>
    </div>
  )
}
