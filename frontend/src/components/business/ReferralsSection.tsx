'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Copy, Link2, Loader2, Send } from 'lucide-react'
import { financeApi, PARTNER_TYPES, REFERRAL_STATUS, REFERRALS_OPEN, type ReferralStatus } from '@/lib/financement'

interface Referral {
  id: string
  partner_id: string
  status: ReferralStatus
  sent_at: string
  viewed_at: string | null
  partner_message: string | null
  link_active: boolean
  financing_partners: { name: string; type: string; email: string | null } | null
}
interface Partner { id: string; name: string; type: string; email: string | null; compatible: boolean; raison: string | null; manque: string[] }
interface Data { consent: boolean; mail_ready: boolean; referrals: Referral[]; partners: Partner[] }

const EDITABLE: ReferralStatus[] = ['sent', 'info_requested', 'interested', 'accepted', 'declined']

/** À quels financeurs le dossier est présenté, et leurs réponses. */
export default function ReferralsSection({ submissionId }: { submissionId: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [partnerId, setPartnerId] = useState('')
  const [sendEmail, setSendEmail] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState<{ url: string; note: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await financeApi<Data>(`/admin/submissions/${submissionId}/referrals`))
    } catch (e: any) {
      setError(e.message)
    }
  }, [submissionId])

  useEffect(() => { load() }, [load])

  const run = async (fn: () => Promise<void>) => {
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

  const showLink = (url: string, note: string) => { setLink({ url, note }); setCopied(false) }

  const present = () => run(async () => {
    const r = await financeApi(`/admin/submissions/${submissionId}/referrals`, {
      method: 'POST', body: { partner_id: partnerId, send_email: sendEmail, message: message || undefined },
    })
    showLink(r.url, r.emailed ? 'E-mail envoyé au financeur.' : sendEmail ? "L'e-mail n'est pas parti : envoyez ce lien vous-même." : 'Envoyez ce lien au financeur.')
    setPartnerId('')
    setMessage('')
    setSendEmail(false)
  })

  const renewLink = (id: string) => run(async () => {
    const r = await financeApi(`/admin/referrals/${id}/link`, { method: 'POST' })
    showLink(r.url, "Nouveau lien créé. L'ancien ne fonctionne plus.")
  })

  const available = data?.partners.filter(p => !data.referrals.some(r => r.partner_id === p.id)) || []
  const selected = available.find(p => p.id === partnerId)
  const canMail = !!data?.mail_ready && !!selected?.email

  return (
    <section className="border border-slate-200 rounded-xl p-4">
      <h3 className="font-bold text-slate-900 text-sm mb-3 flex items-center gap-2">
        <Send className="w-4 h-4 text-[#697357]" /> Présenter à un financeur
      </h3>

      {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
      {!data && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}

      {!REFERRALS_OPEN && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 mb-3">
          Présentation fermée en attendant l&apos;avis du juriste. Aucun lien ne peut être créé ni ouvert.
        </p>
      )}

      {data && !data.consent && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
          Le porteur n&apos;a pas donné (ou a retiré) son accord. Ce dossier ne peut pas être présenté.
        </p>
      )}

      {!!data?.referrals.length && (
        <ul className="divide-y divide-slate-100 mb-4">
          {data.referrals.map(r => (
            <li key={r.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[160px]">
                  <div className="font-semibold text-slate-900">{r.financing_partners?.name}</div>
                  <div className="text-xs text-slate-500">
                    Présenté le {new Date(r.sent_at).toLocaleDateString('fr-FR')}
                    {r.viewed_at ? ` · lien ouvert le ${new Date(r.viewed_at).toLocaleDateString('fr-FR')}` : ' · lien pas encore ouvert'}
                  </div>
                </div>
                {r.status === 'withdrawn' ? (
                  <span className={`text-xs border rounded-md px-2 py-1 ${REFERRAL_STATUS.withdrawn.chip}`}>Retiré</span>
                ) : (
                  <>
                    <select
                      aria-label={`Réponse de ${r.financing_partners?.name}`}
                      value={r.status}
                      disabled={busy}
                      onChange={e => run(async () => { await financeApi(`/admin/referrals/${r.id}`, { method: 'PATCH', body: { status: e.target.value } }) })}
                      className={`text-xs font-semibold border rounded-md px-2 py-1 ${REFERRAL_STATUS[r.status].chip}`}
                    >
                      {EDITABLE.map(s => <option key={s} value={s} className="bg-white text-slate-900">{REFERRAL_STATUS[s].label}</option>)}
                    </select>
                    {REFERRALS_OPEN && data.consent && (
                      <button type="button" disabled={busy} onClick={() => renewLink(r.id)} className="inline-flex items-center gap-1 text-xs text-[#4d553e] underline">
                        <Link2 className="w-3 h-3" /> {r.link_active ? 'Nouveau lien' : 'Lien expiré : en créer un'}
                      </button>
                    )}
                  </>
                )}
              </div>
              {r.partner_message && <p className="mt-2 text-slate-700 bg-slate-50 rounded-lg p-2 whitespace-pre-wrap">« {r.partner_message} »</p>}
            </li>
          ))}
        </ul>
      )}

      {REFERRALS_OPEN && data?.consent && (available.length ? (
        <div className="space-y-3">
          <select
            aria-label="Choisir un financeur"
            value={partnerId}
            onChange={e => { setPartnerId(e.target.value); setSendEmail(false) }}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          >
            <option value="">Choisir un financeur…</option>
            {available.map(p => (
              <option key={p.id} value={p.id}>
                {p.name} ({PARTNER_TYPES[p.type]}){p.compatible ? '' : ` — ${p.raison}`}
              </option>
            ))}
          </select>
          {selected && (
            <>
              {!!selected.manque.length && (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Demandé par ce financeur et absent du dossier : {selected.manque.join(', ')}.
                </p>
              )}
              <label className={`flex items-center gap-2 text-sm ${canMail ? '' : 'text-slate-500'}`}>
                <input type="checkbox" checked={sendEmail} disabled={!canMail} onChange={e => setSendEmail(e.target.checked)} />
                {canMail ? `Envoyer un e-mail à ${selected.email}` : selected.email ? "Envoi d'e-mail non configuré : vous copierez le lien" : 'Pas d\'e-mail enregistré : vous copierez le lien'}
              </label>
              {sendEmail && (
                <textarea
                  aria-label="Message au financeur" value={message} onChange={e => setMessage(e.target.value)} rows={3} maxLength={2000}
                  placeholder="Message au financeur (facultatif)" className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              )}
            </>
          )}
          <button
            type="button" onClick={present} disabled={!partnerId || busy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#697357] hover:bg-[#4d553e] disabled:opacity-50 text-white text-sm font-semibold"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {sendEmail ? 'Présenter et envoyer' : 'Présenter et créer le lien'}
          </button>
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          Aucun autre financeur actif.{' '}
          <Link href="/admin/financement/financeurs" className="text-[#4d553e] font-semibold underline">Compléter le portefeuille</Link>
        </p>
      ))}

      {link && (
        <div className="mt-4 bg-[#f3f5ef] border border-[#8a9576]/40 rounded-lg p-3 text-sm">
          <p className="mb-2">{link.note} Il est valable 30 jours et ne sera plus affiché après fermeture.</p>
          <div className="flex gap-2">
            <input readOnly value={link.url} aria-label="Lien du financeur" onFocus={e => e.target.select()} className="flex-1 min-w-0 border border-slate-300 rounded-md px-2 py-1 text-xs bg-white" />
            <button
              type="button"
              onClick={async () => { try { await navigator.clipboard.writeText(link.url); setCopied(true) } catch { setCopied(false) } }}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-[#697357] text-white text-xs font-semibold"
            >
              <Copy className="w-3 h-3" /> {copied ? 'Copié' : 'Copier'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
