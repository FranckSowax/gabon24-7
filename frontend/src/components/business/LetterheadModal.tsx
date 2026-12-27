'use client'

import React, { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { artwork, DESIGNS, footerLines, headerContacts, LAYOUTS, nameSize, palette, sideWidth } from '@/lib/letterhead-designs'
import { useServicePrices } from '@/lib/service-prices'
import { createWordDocument, downloadWordDocument, getWordDocument, LetterheadData, LetterheadLayout, saveWordDocument, WordDocument } from '@/lib/word-documents'
import { Button, Choice, ColorPicker, Field, ImagePicker, Shell, useTask } from './WordDocumentShell'

const EMPTY: LetterheadData = {
  company: '', tagline: '', legalForm: '', rccm: '', nif: '', address: '', phone: '', email: '', website: '', footerNote: '',
  color: '#4d553e', layout: 'horizon',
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

const artUrl = (layout: LetterheadLayout, color: string) => `data:image/svg+xml,${encodeURIComponent(artwork(layout, color))}`
const mm = (value: number) => `${(value / 210) * 100}cqw`
const pt = (value: number) => mm(value * 0.3528)

/** Aperçu à l'échelle de la page Word (1 % de la largeur = 2,1 mm). */
function Preview({ d, image, note }: { d: LetterheadData; image: string | null; note?: string }) {
  const design = DESIGNS[d.layout]
  const p = palette(d.color)
  const center = design.align === 'center'
  const company = d.company || "Nom de l'entreprise"
  const contacts = headerContacts(d)
  const side = sideWidth(d)
  const soft = design.on ? p.on : '#5b6472'
  const logo = image || note
  const picture = image
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={image} alt="Logo" style={center ? { maxWidth: mm(50), maxHeight: mm(18), margin: `0 auto ${mm(1.8)}` } : { maxWidth: mm(31.7), maxHeight: mm(20) }} className="object-contain" />
    : note && <span className="text-[10px] text-slate-500">{note}</span>
  return (
    <div className="mx-auto w-full max-w-lg lg:max-w-[min(32rem,calc((92dvh-11rem)*0.707))] shadow-lg" style={{ containerType: 'inline-size' }}>
      <div className="relative w-full aspect-[210/297] bg-white bg-cover overflow-hidden" style={{ backgroundImage: `url("${artUrl(d.layout, d.color)}")`, fontFamily: design.serif ? 'Georgia, serif' : 'Calibri, Carlito, sans-serif', lineHeight: 1.22 }}>
        <div className={`absolute flex items-center ${center ? 'flex-col text-center' : ''}`} style={{ top: mm(design.header), left: mm(design.left), right: mm(design.right) }}>
          {logo && (center ? picture : <div className="shrink-0 flex justify-center" style={{ width: mm(36), padding: mm(1), backgroundColor: design.on ? '#fff' : undefined }}>{picture}</div>)}
          <div className="min-w-0 flex-1 break-words" style={center ? undefined : { paddingLeft: logo ? mm(3.5) : 0, paddingRight: side ? mm(design.gap || 0) : 0 }}>
            <div style={{ color: design.on ? p.on : p.ink, fontSize: pt(nameSize(company, design)), fontWeight: design.caps ? 400 : 700, letterSpacing: design.caps ? pt(2.5) : undefined }}>{design.caps ? company.toUpperCase() : company}</div>
            {d.tagline && <div style={{ color: soft, fontSize: pt(9.5), marginTop: pt(2), fontStyle: design.serif ? 'italic' : undefined }}>{d.tagline}</div>}
          </div>
          {side > 0 && (
            <div className="shrink-0 text-right break-words" style={{ width: mm(side), fontSize: pt(8.5), color: design.on ? p.onDark : soft }}>
              {contacts.map((c, i) => <div key={i}>{c}</div>)}
            </div>
          )}
        </div>
        <div className={`absolute break-words ${center ? 'text-center' : ''}`} style={{ bottom: mm(design.footer), left: mm(design.left), right: mm(design.right), fontSize: pt(8), color: '#5b6472' }}>
          {footerLines({ ...d, company }).map((f, i) => <div key={i} style={i === 0 ? { fontWeight: 700, color: '#374151' } : undefined}>{f}</div>)}
        </div>
      </div>
    </div>
  )
}

function DesignPicker({ value, color, onChange }: { value: LetterheadLayout; color: string; onChange: (layout: LetterheadLayout) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700 mb-1">Modèle</legend>
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {(LAYOUTS as LetterheadLayout[]).map((layout) => (
          <button key={layout} type="button" aria-pressed={value === layout} onClick={() => onChange(layout)}
            className={`rounded-lg border-2 p-1 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#697357] ${value === layout ? 'border-[#4d553e] bg-[#4d553e]/10' : 'border-slate-200 hover:border-slate-400'}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={artUrl(layout, color)} alt="" className="w-full aspect-[210/297] bg-white border border-slate-200 rounded" />
            <span className="block mt-1 text-[11px] sm:text-xs font-medium text-slate-700 truncate">{DESIGNS[layout].name}</span>
          </button>
        ))}
      </div>
    </fieldset>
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
          <DesignPicker value={d.layout} color={d.color} onChange={(layout) => set({ layout })} />
          <ColorPicker value={d.color} onChange={(color) => set({ color })} />
          <div className="grid sm:grid-cols-2 gap-3">
            {FIELDS.map((f) => <Field key={f.key} {...{ label: f.label, placeholder: f.placeholder, max: f.max, required: f.required }} value={d[f.key]} onChange={(v) => set({ [f.key]: v })} />)}
          </div>
        </div>
        <div className="bg-slate-200 p-4 sm:p-6"><div className="lg:sticky lg:top-6"><Preview d={d} image={image || logo?.url || null} note={logo && !logo.url ? 'Votre logo' : undefined} /></div></div>
      </div>
    </Shell>
  )
}
