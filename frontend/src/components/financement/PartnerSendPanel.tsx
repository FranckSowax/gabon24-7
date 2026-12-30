'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Eye, Loader2, Send, Upload } from 'lucide-react'
import { financeApi, openPdf, PARTNER_TYPES, uploadPiece } from '@/lib/financement'

interface Ask { key: string; label: string; help: string | null; personal: boolean; long: boolean }
interface Partner {
  id: string
  name: string
  type: string
  compatible: boolean
  reason: string | null
  ready: boolean
  has_personal: boolean
  missing_fields: Ask[]
  missing_documents: Ask[]
}
interface Result { sent: string[]; by_hand: string[]; skipped: { name: string; reason: string }[] }

const uniq = (asks: Ask[]) => asks.filter((a, i) => asks.findIndex(b => b.key === a.key) === i)

/** Le porteur choisit ses financeurs, complète ce que chacun demande, puis envoie. */
export default function PartnerSendPanel({ projectId, hasSimulation, submissionId, sentTo, entrust, onDone }: {
  projectId: string
  hasSimulation: boolean
  submissionId: string | null
  sentTo: string[]
  entrust: () => Promise<string>
  onDone: () => Promise<void>
}) {
  const [partners, setPartners] = useState<Partner[] | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [identity, setIdentity] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  const load = useCallback(async () => {
    setPartners((await financeApi<{ partners: Partner[] }>(`/projects/${projectId}/partners`)).partners)
  }, [projectId])
  useEffect(() => { load().catch((e: any) => setError(e.message)) }, [load])

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name)
    setError(null)
    try { await fn() } catch (e: any) { setError(e.message) } finally { setBusy(null) }
  }

  const open = (partners || []).filter(p => !sentTo.includes(p.name))
  const selected = open.filter(p => chosen.includes(p.id) && p.compatible)
  const ready = selected.filter(p => p.ready)
  const fields = uniq(selected.flatMap(p => p.missing_fields))
  const documents = uniq(selected.flatMap(p => p.missing_documents))
  const typed = fields.filter(f => drafts[f.key]?.trim())

  const saveAnswers = () => run('answers', async () => {
    await financeApi(`/projects/${projectId}/answers`, { method: 'PUT', body: { answers: Object.fromEntries(typed.map(f => [f.key, drafts[f.key].trim()])) } })
    setDrafts({})
    await load()
  })
  const send = () => run('send', async () => {
    const id = submissionId || await entrust()
    try {
      if (ready.length) {
        const r = await financeApi<Result>(`/my-submissions/${id}/send`, { method: 'POST', body: { partner_ids: ready.map(p => p.id), consent, share_identity: identity } })
        setResult(r)
        setChosen(c => c.filter(x => !ready.some(p => p.id === x)))
      }
      setConsent(false)
      setIdentity(false)
    } finally {
      await onDone() // le dossier est confié même si l'envoi échoue : la page doit le montrer
    }
  })

  return (
    <section className="bg-white border-2 border-[#8a9576] rounded-2xl p-5 h-fit lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
      <h2 className="font-bold mb-3">{submissionId ? 'Envoyer à d\'autres financeurs' : '3. Envoyer mon dossier'}</h2>

      {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
      {result && (
        <div role="status" className="mb-4 text-sm bg-[#f3f5ef] border border-[#8a9576]/40 rounded-lg p-3 space-y-1">
          {!!result.sent.length && <p>Dossier envoyé à {result.sent.join(', ')}.</p>}
          {!!result.by_hand.length && <p>Gabon Insight présentera votre dossier à {result.by_hand.join(', ')}.</p>}
          {result.skipped.map(s => <p key={s.name}>{s.name} : pas envoyé. {s.reason}.</p>)}
        </div>
      )}

      {!hasSimulation ? (
        <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">
          Enregistrez d&apos;abord votre simulation : elle fixe le montant demandé et les financeurs possibles.
        </p>
      ) : !partners ? (
        !error && <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
      ) : (
        <>
          {open.length ? (
            <>
              <p className="text-sm text-slate-600 mb-3">Choisissez vos financeurs. Chacun reçoit votre dossier avec les éléments qu&apos;il demande.</p>
              <ul className="space-y-2 mb-4">
                {open.map(p => {
                  const missing = p.missing_fields.length + p.missing_documents.length
                  return (
                    <li key={p.id} className={`border rounded-lg p-3 text-sm ${chosen.includes(p.id) ? 'border-[#697357]' : 'border-slate-200'}`}>
                      <label className="grid grid-cols-[auto_1fr] gap-2">
                        <input
                          type="checkbox" className="mt-1 h-4 w-4" disabled={!p.compatible} checked={p.compatible && chosen.includes(p.id)}
                          onChange={e => setChosen(c => (e.target.checked ? [...c, p.id] : c.filter(x => x !== p.id)))}
                        />
                        <span>
                          <span className={`font-semibold ${p.compatible ? '' : 'text-slate-500'}`}>{p.name}</span> <span className="text-slate-500">{PARTNER_TYPES[p.type]}</span>
                          <span className={`block ${p.ready && p.compatible ? 'text-emerald-700' : 'text-slate-600'}`}>
                            {!p.compatible ? p.reason : p.ready ? 'Dossier complet' : `${missing} élément${missing > 1 ? 's' : ''} à compléter`}
                          </span>
                        </span>
                      </label>
                      {p.compatible && (
                        <button type="button" onClick={() => run('pdf', () => openPdf(`/projects/${projectId}/partners/${p.id}/apercu.pdf${identity ? '?identite=1' : ''}`))} className="mt-1 ml-6 inline-flex items-center gap-1 text-[#4d553e] underline">
                          <Eye className="w-3.5 h-3.5" /> Voir ce qu&apos;il recevra
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          ) : (
            <p className="text-sm text-slate-600 mb-4">
              {sentTo.length ? 'Votre dossier a été envoyé à tous les financeurs disponibles.' : 'Aucun financeur n\'est encore disponible. Confiez-nous votre dossier : nous vous préviendrons.'}
            </p>
          )}

          {!!(fields.length || documents.length) && (
            <div className="mb-4 border-t border-slate-200 pt-4">
              <h3 className="font-semibold text-sm mb-2">À compléter pour les financeurs choisis</h3>
              <div className="space-y-3">
                {fields.map(f => (
                  <label key={f.key} className="block text-sm">
                    <span className="block font-medium text-slate-700 mb-1">{f.label}</span>
                    {f.help && <span className="block text-slate-500 mb-1">{f.help}</span>}
                    {f.long
                      ? <textarea rows={2} maxLength={5000} value={drafts[f.key] || ''} onChange={e => setDrafts({ ...drafts, [f.key]: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2" />
                      : <input maxLength={5000} value={drafts[f.key] || ''} onChange={e => setDrafts({ ...drafts, [f.key]: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2" />}
                  </label>
                ))}
                {!!fields.length && (
                  <button type="button" onClick={saveAnswers} disabled={!typed.length || !!busy} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#697357] text-[#4d553e] text-sm font-semibold disabled:opacity-50">
                    {busy === 'answers' && <Loader2 className="w-4 h-4 animate-spin" />} Enregistrer mes réponses
                  </button>
                )}
                {documents.map(d => (
                  <div key={d.key} className="text-sm">
                    <label className="flex items-center gap-2 border border-dashed border-slate-300 rounded-lg px-3 py-2 cursor-pointer focus-within:border-[#697357]">
                      {busy === d.key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-[#697357]" />}
                      <span>Ajouter : {d.label}</span>
                      <input
                        type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={!!busy}
                        onChange={e => { const f = e.target.files?.[0]; if (f) run(d.key, async () => { await uploadPiece(projectId, d.key, f); await load() }); e.target.value = '' }}
                      />
                    </label>
                    {d.help && <p className="text-slate-500 mt-1">{d.help}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(!submissionId || !!ready.length) && (
            <>
              {ready.some(p => p.has_personal) && (
                <label className="grid grid-cols-[auto_1fr] items-start gap-2 text-sm text-slate-700 mb-3">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={identity} onChange={e => setIdentity(e.target.checked)} />
                  <span>J&apos;accepte aussi de leur montrer mes éléments personnels (identité, contact, RIB et pièces de ce type). Sinon, ils devront les demander à Gabon Insight.</span>
                </label>
              )}
              <label className="grid grid-cols-[auto_1fr] items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={consent} onChange={e => setConsent(e.target.checked)} />
                <span>
                  {ready.length
                    ? <>J&apos;autorise Gabon Insight à envoyer ce dossier et ses pièces à <b>{ready.map(p => p.name).join(', ')}</b>{submissionId ? '' : ', et à le présenter à d\'autres financeurs de son portefeuille, sans mes éléments personnels'}.</>
                    : 'J\'autorise Gabon Insight à présenter ce dossier et ses pièces aux financeurs de son portefeuille, sans mes éléments personnels.'}
                  {' '}Je peux retirer mon accord à tout moment.
                </span>
              </label>
              <button
                onClick={send} disabled={!consent || !!busy}
                className="mt-4 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-white bg-[#697357] hover:bg-[#4d553e] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {ready.length ? `Envoyer à ${ready.length} financeur${ready.length > 1 ? 's' : ''}` : 'Confier mon dossier'}
              </button>
              {ready.length < selected.length && <p className="text-sm text-slate-600 mt-2">Les financeurs dont le dossier est incomplet ne recevront rien pour l&apos;instant.</p>}
            </>
          )}
          <p className="text-xs text-slate-500 mt-3 flex gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> Le financeur décide seul de son accord et de ses conditions. Gabon Insight ne garantit pas un financement.
          </p>
        </>
      )}
    </section>
  )
}
