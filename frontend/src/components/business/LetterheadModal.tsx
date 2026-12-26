'use client'

import React, { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { useServicePrices } from '@/lib/service-prices'
import { createWordDocument, downloadWordDocument, getWordDocument, LetterheadData, saveWordDocument, WordDocument } from '@/lib/word-documents'
import { Button, Choice, ColorPicker, Field, ImagePicker, Shell, useTask } from './WordDocumentShell'

const EMPTY: LetterheadData = {
  company: '', tagline: '', legalForm: '', rccm: '', nif: '', address: '', phone: '', email: '', website: '', footerNote: '',
  color: '#4d553e', layout: 'gauche',
}

const FIELDS: { key: keyof LetterheadData; label: string; placeholder?: string; max?: number; required?: boolean }[] = [
  { key: 'company', label: "Nom de l'entreprise", required: true },
  { key: 'tagline', label: 'Activité ou slogan', max: 150 },
  { key: 'address', label: 'Adresse', placeholder: 'Quartier, ville', max: 200 },
  { key: 'phone', label: 'Téléphone', max: 60 },
  { key: 'email', label: 'E-mail', max: 120 },
  { key: 'website', label: 'Site web', max: 120 },
  { key: 'legalForm', label: 'Forme juridique et capital', placeholder: 'SARL au capital de…', max: 120 },
  { key: 'rccm', label: 'RCCM', max: 60 },
  { key: 'nif', label: 'NIF', max: 60 },
  { key: 'footerNote', label: 'Autre mention en pied de page', placeholder: 'Ex : numéro de compte', max: 200 },
]

function Preview({ d, image, note }: { d: LetterheadData; image: string | null; note?: string }) {
  const band = d.layout === 'bandeau'
  const center = d.layout === 'centre'
  const footer = [
    [d.company, d.legalForm, d.rccm && `RCCM : ${d.rccm}`, d.nif && `NIF : ${d.nif}`],
    [d.address, d.phone && `Tél. : ${d.phone}`, d.email, d.website],
    [d.footerNote],
  ].map((p) => p.filter(Boolean).join('  •  ')).filter(Boolean)
  return (
    <div className="bg-white shadow-lg mx-auto w-full max-w-md aspect-[210/297] p-[7%] flex flex-col text-slate-900">
      <div className={center ? 'text-center border-b-2 pb-2' : band ? 'flex items-stretch' : 'flex items-center gap-3 border-b-2 pb-2'} style={{ borderColor: d.color }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {image && <img src={image} alt="Logo" className={`max-h-14 max-w-24 object-contain ${center ? 'mx-auto mb-1' : 'self-center'} ${band ? 'mr-2' : ''}`} />}
        {note && <span className="text-[10px] text-slate-500 self-center">{note}</span>}
        <div className={band ? 'flex-1 p-3 text-white' : ''} style={band ? { backgroundColor: d.color } : undefined}>
          <div className="font-bold text-lg leading-tight break-words" style={band ? undefined : { color: d.color }}>{d.company || "Nom de l'entreprise"}</div>
          {d.tagline && <div className={`text-xs ${band ? '' : 'text-slate-500'}`}>{d.tagline}</div>}
        </div>
      </div>
      <div className="flex-1" />
      <div className="border-t-2 pt-1 text-center text-[8px] leading-snug text-slate-600 break-words" style={{ borderColor: d.color }}>
        {footer.map((f, i) => <div key={i} className={i === 0 ? 'font-semibold' : ''}>{f}</div>)}
      </div>
    </div>
  )
}

export default function LetterheadModal({ projectId, documentId, logos, onClose, onSaved }: {
  projectId: string; documentId?: string | null
  /** Logos déjà créés dans ce projet. */
  logos: { id: string; title: string; url: string | null }[]
  onClose: () => void; onSaved: () => void
}) {
  const prices = useServicePrices()
  const price = prices.letterhead ?? 10
  const { busy, error, setError, run } = useTask()
  const [doc, setDoc] = useState<WordDocument<LetterheadData> | null>(null)
  const [d, setD] = useState<LetterheadData>(EMPTY)
  const [image, setImage] = useState<string | null>(null)
  const [logoId, setLogoId] = useState<string | null>(null)
  const set = (patch: Partial<LetterheadData>) => setD((prev) => ({ ...prev, ...patch }))

  const show = (next: WordDocument<LetterheadData>) => { setDoc(next); setD(next.data); setImage(next.image); setLogoId(null) }
  useEffect(() => {
    if (documentId) run('Ouverture…', async () => show(await getWordDocument<LetterheadData>(documentId)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId])

  const save = () => run(doc ? 'Enregistrement…' : 'Création du modèle…', async () => {
    let current = doc
    if (!current) {
      current = await createWordDocument<LetterheadData>('letterhead', { projectId, data: d, image, logoDocumentId: image ? null : logoId })
    } else {
      current = await saveWordDocument<LetterheadData>(current.id, { data: d, image: image !== current.image ? image : null, removeImage: !image })
    }
    show(current)
    onSaved()
    await downloadWordDocument(current.id, current.title)
  })

  const logo = logos.find((l) => l.id === logoId)
  return (
    <Shell
      title="Papier à en-tête" subtitle="Un modèle Word vierge, avec votre logo, votre en-tête et votre pied de page."
      busy={busy} error={error} onClose={onClose}
      footer={<>
        <span className="mr-auto text-xs text-slate-600">{doc ? 'Modifications et téléchargements gratuits.' : `${price} crédits, puis modifications gratuites.`}</span>
        <Button onClick={save} disabled={!d.company.trim() || (!!documentId && !doc)}>
          <Download className="w-4 h-4" />{doc ? 'Enregistrer et télécharger' : `Créer le modèle Word (${price} crédits)`}
        </Button>
      </>}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2">
        <div className="p-4 sm:p-6 space-y-4">
          <ImagePicker label="Logo (facultatif)" image={image} onError={setError} onChange={(v) => { setImage(v); setLogoId(null) }} />
          {!doc && !image && logos.length > 0 && (
            <Choice label="Ou un logo de ce projet" value={logoId || ''} onChange={(v) => setLogoId(v || null)}
              options={[{ value: '', label: 'Aucun' }, ...logos.map((l, i) => ({ value: l.id, label: `Logo ${i + 1}` }))]} />
          )}
          <Choice label="Présentation" value={d.layout} onChange={(layout) => set({ layout })}
            options={[{ value: 'gauche', label: 'Logo à gauche' }, { value: 'centre', label: 'Centrée' }, { value: 'bandeau', label: 'Bandeau de couleur' }]} />
          <ColorPicker value={d.color} onChange={(color) => set({ color })} />
          <div className="grid sm:grid-cols-2 gap-3">
            {FIELDS.map((f) => <Field key={f.key} {...{ label: f.label, placeholder: f.placeholder, max: f.max, required: f.required }} value={d[f.key]} onChange={(v) => set({ [f.key]: v })} />)}
          </div>
        </div>
        <div className="bg-slate-200 p-4 sm:p-6"><Preview d={d} image={image || logo?.url || null} note={logo && !logo.url ? 'Votre logo' : undefined} /></div>
      </div>
    </Shell>
  )
}
