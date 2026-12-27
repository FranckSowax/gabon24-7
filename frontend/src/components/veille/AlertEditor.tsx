'use client'

/** Fenêtre de création ou de modification d'une veille. */
import { FormEvent, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import AlertFields from './AlertFields'
import { EMPTY_ALERT, isChosen, SavedAlert, VeilleAlert, veilleApi } from '@/lib/veille'

interface Props {
  alert: SavedAlert | null
  max: number
  /** Administration : client pour qui la veille est créée */
  userId?: string
  onClose: () => void
  onSaved: () => void
}

export default function AlertEditor({ alert, max, userId, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState<VeilleAlert>(alert
    ? { name: alert.name, keywords: alert.keywords || [], categories: alert.categories || [], other_activity: alert.other_activity || null, scope: alert.scope, zone: alert.zone }
    : EMPTY_ALERT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      if (alert) await veilleApi(`/api/alerts/${alert.id}`, 'PUT', value)
      else await veilleApi('/api/alerts/create', 'POST', { ...value, ...(userId ? { user_id: userId } : {}) })
      onSaved()
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="veille-titre" className="m-auto w-[calc(100%-1.5rem)] max-w-2xl rounded-xl bg-white p-0 text-left backdrop:bg-black/50">
      <form onSubmit={save} className="flex max-h-[90dvh] !flex-nowrap flex-col">
        <div className="flex !flex-nowrap items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 id="veille-titre" className="text-lg font-bold text-slate-900">{alert ? 'Modifier la veille' : 'Nouvelle veille'}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-full p-2 text-slate-700 hover:bg-slate-100"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-6">
          <label className="block font-semibold text-slate-900">Nom (facultatif)
            <input value={value.name || ''} maxLength={200} onChange={(e) => setValue({ ...value, name: e.target.value })} className="mt-3 block w-full rounded-lg border border-slate-300 px-4 py-3 text-base font-normal focus:border-orange-700 focus:outline-none focus:ring-1 focus:ring-orange-700" />
          </label>
          <AlertFields value={value} onChange={setValue} max={max} />
        </div>
        <div className="border-t border-slate-200 px-5 py-4">
          {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy || !isChosen(value)} className="w-full rounded-lg bg-orange-700 px-6 py-3 font-semibold text-white hover:bg-orange-800 disabled:opacity-50">{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </form>
    </dialog>
  )
}
