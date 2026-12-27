'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Download, FileText, Pencil, Trash2 } from 'lucide-react'
import CvModal from '@/components/business/CvModal'
import { CvSummary, CvTemplate, deleteWordDocument, downloadWordDocument, listMyCvs } from '@/lib/word-documents'

export type OpenCv = { id?: string; template?: CvTemplate; color?: string } | null

/** CV de la personne : liste, ouverture, téléchargement et suppression. `open` est piloté par la page. */
export default function MyCvs({ userId, open, setOpen }: { userId: string; open: OpenCv; setOpen: (open: OpenCv) => void }) {
  const [cvs, setCvs] = useState<CvSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try { setCvs(await listMyCvs()); setError(null) } catch { setError("Vos CV n'ont pas pu être chargés.") }
  }, [])
  useEffect(() => { setCvs(null); refresh() }, [userId, refresh])

  const act = async (cv: CvSummary, task: () => Promise<void>) => {
    setBusy(cv.id)
    setError(null)
    try { await task() } catch (e) { setError(e instanceof Error ? e.message : 'Une erreur est survenue. Réessayez.') } finally { setBusy(null) }
  }
  const remove = (cv: CvSummary) => {
    if (!window.confirm(`Supprimer définitivement « ${cv.title} »${cv.project_id ? ' ? Il sera aussi retiré de votre projet.' : ' ?'}`)) return
    act(cv, async () => { await deleteWordDocument(cv.id); await refresh() })
  }
  const action = 'inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40'

  return (
    <>
      {error && <p role="alert" className="mb-3 p-3 rounded-lg bg-red-50 text-red-800 text-sm">{error} <button type="button" onClick={refresh} className="underline font-semibold">Actualiser</button></p>}
      {!cvs && !error && <p className="text-gray-600">Chargement…</p>}
      {cvs?.length === 0 && <p className="p-6 rounded-xl border border-dashed border-gray-300 text-gray-600">Vos CV apparaîtront ici dès leur création. Vous pourrez les modifier quand vous voulez.</p>}
      {!!cvs?.length && (
        <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
          {cvs.map((cv) => (
            <li key={cv.id} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
              <FileText className="w-5 h-5 shrink-0 text-orange-700" />
              <div className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] sm:basis-40">
                <p className="font-semibold text-gray-900 truncate">{cv.title}</p>
                <p className="text-xs text-gray-600">Modifié le {new Date(cv.updated_at || cv.created_at).toLocaleDateString('fr-FR')}</p>
              </div>
              <button type="button" onClick={() => setOpen({ id: cv.id })} className={action}><Pencil className="w-4 h-4" />Ouvrir</button>
              <button type="button" disabled={busy === cv.id} onClick={() => act(cv, () => downloadWordDocument(cv.id, cv.title))} aria-label={`Télécharger ${cv.title} en Word`} className={action}><Download className="w-4 h-4" />Word</button>
              <button type="button" disabled={busy === cv.id} onClick={() => remove(cv)} aria-label={`Supprimer ${cv.title}`} className="p-2 rounded-lg text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <CvModal
          key={open.id || open.template || 'nouveau'}
          documentId={open.id}
          template={open.template}
          color={open.color}
          onClose={() => setOpen(null)}
          onSaved={() => { refresh(); window.dispatchEvent(new Event('credits-updated')) }}
        />
      )}
    </>
  )
}
