'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { financeApi } from '@/lib/financement'

interface Item { key: string; label?: string | null; help?: string | null; required?: boolean; personal?: boolean }
interface Section { title: string; fields: Item[] }
export interface DossierFormat {
  sections?: Section[]
  documents?: Item[]
  min_apport_pct?: number | null
  max_duree_mois?: number | null
  source_url?: string | null
  verified_at?: string | null
}
interface Entry { key: string; label: string; personal: boolean }
interface Catalogue { fields: Entry[]; documents: Entry[]; default_format: Required<Pick<DossierFormat, 'sections' | 'documents'>> }

const field = 'border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white'
const icon = 'p-1.5 rounded hover:bg-slate-100 disabled:opacity-30'

// Même intitulé, même clé : la réponse du porteur sert à tous les financeurs qui posent la question.
const customKey = (label: string) =>
  `x_${label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 38)}`
const move = <T,>(list: T[], i: number, by: number) => {
  const next = [...list]
  const [x] = next.splice(i, 1)
  next.splice(i + by, 0, x)
  return next
}

/** Ce que le financeur veut voir dans un dossier : rubriques, paramètres et pièces, dans son ordre. */
export default function DossierFormatEditor({ value, onChange }: { value: DossierFormat; onChange: (f: DossierFormat) => void }) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    financeApi<Catalogue>('/admin/dossier-format/catalogue').then(setCatalogue).catch(() => setFailed(true))
  }, [])

  if (failed) return <p className="mt-6 text-sm text-rose-700">Le format de dossier n&apos;a pas pu être chargé. Rechargez la page.</p>
  if (!catalogue) return null

  const sections = value.sections || []
  const documents = value.documents || []
  const custom = sections.length > 0 || documents.length > 0
  const usedFields = new Set(sections.flatMap(s => s.fields.map(f => f.key)))
  const setSections = (next: Section[]) => onChange({ ...value, sections: next })
  const setSection = (i: number, s: Section) => setSections(sections.map((x, j) => (j === i ? s : x)))

  return (
    <fieldset className="mt-6 border-t border-slate-200 pt-5">
      <legend className="font-bold text-slate-900 pr-3">Format du dossier</legend>
      <p className="text-sm text-slate-600 mb-4">
        Le dossier de chaque porteur est présenté à ce financeur avec ces rubriques, dans cet ordre. Un élément obligatoire absent bloque l&apos;envoi et est demandé au porteur.
      </p>

      {!custom ? (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm">
          <p className="text-slate-700 mb-3">Format standard : ce financeur n&apos;a pas encore précisé ses exigences.</p>
          <button type="button" onClick={() => onChange({ ...value, ...structuredClone(catalogue.default_format) })} className="font-semibold text-[#4d553e] underline">
            Personnaliser le format
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {sections.map((s, i) => (
              <div key={i} className="border border-slate-200 rounded-lg p-3">
                <div className="flex items-center gap-1 mb-2">
                  <input aria-label={`Titre de la rubrique ${i + 1}`} required maxLength={120} value={s.title} onChange={e => setSection(i, { ...s, title: e.target.value })} className={`${field} flex-1 min-w-0 font-semibold`} />
                  <button type="button" className={icon} disabled={i === 0} onClick={() => setSections(move(sections, i, -1))} aria-label="Monter la rubrique"><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" className={icon} disabled={i === sections.length - 1} onClick={() => setSections(move(sections, i, 1))} aria-label="Descendre la rubrique"><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" className={icon} onClick={() => setSections(sections.filter((_, j) => j !== i))} aria-label="Retirer la rubrique"><X className="w-4 h-4" /></button>
                </div>
                <Items items={s.fields} catalogue={catalogue.fields} used={usedFields} noun="un paramètre" onChange={fields => setSection(i, { ...s, fields })} />
              </div>
            ))}
            <button type="button" onClick={() => setSections([...sections, { title: '', fields: [] }])} className="text-sm font-semibold text-[#4d553e] underline">Ajouter une rubrique</button>
          </div>

          <h3 className="font-semibold text-slate-900 text-sm mt-5 mb-2">Pièces à fournir</h3>
          <Items items={documents} catalogue={catalogue.documents} used={new Set(documents.map(d => d.key))} noun="une pièce" onChange={next => onChange({ ...value, documents: next })} />
          <button type="button" onClick={() => { if (confirm('Revenir au format standard ? Les rubriques et pièces ci-dessus seront effacées.')) onChange({ ...value, sections: [], documents: [] }) }} className="mt-4 text-sm text-slate-600 underline">
            Revenir au format standard
          </button>
        </>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5">
        <Small label="Apport minimum (%)" type="number" min={0} max={100} value={value.min_apport_pct ?? ''} onChange={v => onChange({ ...value, min_apport_pct: v === '' ? null : Number(v) })} />
        <Small label="Durée maximum (mois)" type="number" min={1} max={600} value={value.max_duree_mois ?? ''} onChange={v => onChange({ ...value, max_duree_mois: v === '' ? null : Number(v) })} />
        <Small label="Source des exigences" type="url" placeholder="https://" value={value.source_url || ''} onChange={v => onChange({ ...value, source_url: v })} />
        <Small label="Vérifiées le" type="date" value={value.verified_at || ''} onChange={v => onChange({ ...value, verified_at: v })} />
      </div>
    </fieldset>
  )
}

function Small({ label, onChange, ...props }: { label: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  return (
    <label className="block text-sm">
      <span className="block mb-1 font-medium text-slate-700">{label}</span>
      <input {...props} onChange={e => onChange(e.target.value)} className={`${field} w-full`} />
    </label>
  )
}

function Items({ items, catalogue, used, noun, onChange }: {
  items: Item[]; catalogue: Entry[]; used: Set<string>; noun: string; onChange: (items: Item[]) => void
}) {
  const [own, setOwn] = useState('')
  const set = (i: number, patch: Partial<Item>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const ownKey = customKey(own)
  const addOwn = () => {
    if (ownKey.length < 4 || used.has(ownKey)) return
    onChange([...items, { key: ownKey, label: own.trim(), required: true, personal: true }])
    setOwn('')
  }

  return (
    <>
      <ul className="divide-y divide-slate-100">
        {items.map((it, i) => {
          const known = catalogue.find(c => c.key === it.key)
          return (
            <li key={it.key} className="py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <input
                aria-label={`Intitulé de ${known?.label || it.label}`} maxLength={200} required={!known} placeholder={known?.label}
                value={it.label || ''} onChange={e => set(i, { label: e.target.value })} className={`${field} flex-1 min-w-[180px] py-1 placeholder:text-slate-700`}
              />
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={!!it.required} onChange={e => set(i, { required: e.target.checked })} /> Obligatoire</label>
              {known
                ? known.personal && <span className="text-xs text-slate-500">personnel</span>
                : <label className="inline-flex items-center gap-1.5" title="Montré seulement si le porteur accepte de partager son identité"><input type="checkbox" checked={it.personal !== false} onChange={e => set(i, { personal: e.target.checked })} /> Personnel</label>}
              <span className="inline-flex">
                <button type="button" className={icon} disabled={i === 0} onClick={() => onChange(move(items, i, -1))} aria-label="Monter"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" className={icon} disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))} aria-label="Descendre"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" className={icon} onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Retirer ${it.label || known?.label}`}><X className="w-3.5 h-3.5" /></button>
              </span>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2 mt-2">
        <select aria-label={`Ajouter ${noun}`} value="" onChange={e => onChange([...items, { key: e.target.value, required: true }])} className={`${field} py-1`}>
          <option value="">Ajouter {noun}…</option>
          {catalogue.filter(c => !used.has(c.key)).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <input
          aria-label={`Ajouter ${noun} propre à ce financeur`} placeholder="Ou une demande propre à ce financeur" value={own} maxLength={200}
          onChange={e => setOwn(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOwn() } }} className={`${field} py-1 flex-1 min-w-[220px]`}
        />
        <button type="button" onClick={addOwn} disabled={ownKey.length < 4 || used.has(ownKey)} className="px-3 py-1 rounded-lg border border-slate-300 text-sm disabled:opacity-50">Ajouter</button>
      </div>
    </>
  )
}
