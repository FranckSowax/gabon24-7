'use client'

/** Adresses qui reçoivent le récapitulatif du matin. */
import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { veilleApi } from '@/lib/veille'

interface Recipient { id: string; email: string; unsubscribed_at: string | null }
interface Data { recipients: Recipient[]; max: number; accountEmail: string }

export default function RecapEmails() {
  const [data, setData] = useState<Data | null>(null)
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [testing, setTesting] = useState(false)
  const [sent, setSent] = useState(false)
  const load = useCallback(() => veilleApi<unknown>('/api/veille/recipients').then((d) => setData(d as Data)).catch((e) => setMessage(e.message)), [])
  useEffect(() => { void load() }, [load])

  const act = async (path: string, method: string, body?: unknown) => {
    setMessage('')
    try { await veilleApi(path, method, body); setEmail(''); await load() } catch (e) { setMessage((e as Error).message) }
  }
  const test = async () => {
    setMessage(''); setSent(false); setTesting(true)
    try { await veilleApi('/api/veille/test-email', 'POST'); setSent(true) } catch (e) { setMessage((e as Error).message) }
    setTesting(false)
  }
  const add = (event: FormEvent) => { event.preventDefault(); void act('/api/veille/recipients', 'POST', { email }) }

  return (
    <section aria-labelledby="recap">
      <h2 id="recap" className="text-xl font-bold text-slate-900">E-mail du matin</h2>
      <p className="mt-1 text-slate-700">Chaque matin vers 7 h, le récapitulatif des articles retenus depuis la veille.</p>
      {data && (
        <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
          {data.recipients.map((item) => (
            <li key={item.id} className="flex !flex-nowrap items-center justify-between gap-3 py-3">
              <span className="min-w-0"><span className="block truncate text-slate-900">{item.email}</span>{item.unsubscribed_at && <span className="text-sm text-slate-600">Ne souhaite plus le recevoir</span>}</span>
              {item.unsubscribed_at && item.email === data.accountEmail
                ? <button type="button" onClick={() => act('/api/veille/recipients', 'POST', { email: item.email })} className="flex-shrink-0 font-semibold text-orange-800 underline underline-offset-4">Réactiver</button>
                : <button type="button" aria-label={`Retirer ${item.email}`} onClick={() => act(`/api/veille/recipients/${item.id}`, 'DELETE')} className="flex-shrink-0 rounded-lg p-2.5 text-slate-700 hover:bg-slate-100"><Trash2 className="h-5 w-5" aria-hidden="true" /></button>}
            </li>
          ))}
          {data.recipients.length === 0 && <li className="py-3 text-slate-700">Aucune adresse : le récapitulatif n’est pas envoyé.</li>}
        </ul>
      )}
      {data && data.recipients.length < data.max && (
        <form onSubmit={add} className="mt-4 flex !flex-nowrap gap-2">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Adresse e-mail à ajouter" placeholder="adresse@entreprise.ga" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-base focus:border-orange-700 focus:outline-none focus:ring-1 focus:ring-orange-700" />
          <button type="submit" className="flex-shrink-0 rounded-lg bg-slate-900 px-5 font-semibold text-white hover:bg-slate-700">Ajouter</button>
        </form>
      )}
      {data && (
        <p className="mt-4 text-sm text-slate-700" aria-live="polite">
          <button type="button" onClick={test} disabled={testing} className="font-semibold text-orange-800 underline underline-offset-4 disabled:opacity-50">{testing ? 'Envoi…' : 'M’envoyer un e-mail de test'}</button>
          {sent && <span className="ml-2">Envoyé à {data.accountEmail}. Regardez aussi dans les courriers indésirables.</span>}
        </p>
      )}
      <p role="status" className="mt-2 text-sm text-red-700 empty:hidden">{message}</p>
    </section>
  )
}
