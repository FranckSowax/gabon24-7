'use client'

/** Ce que suit une veille : activités, mots-clés, étendue et zone, avec le volume d'articles attendu. */
import { useEffect, useId, useState } from 'react'
import { Check, Plus, X } from 'lucide-react'
import { isChosen, useVeilleOptions, VeilleAlert, veilleApi } from '@/lib/veille'

interface Preview { count: number; perDay: number; samples: { id: string; title: string; media: string | null }[] }
interface Props { value: VeilleAlert; onChange: (alert: VeilleAlert) => void; /** Activités et mots-clés permis ; -1 : illimité */ max: number }

const SCOPES = [
  { key: 'precis', title: 'Précis', text: 'Le sujet est dans le titre ou les mots-clés de l’article.' },
  { key: 'large', title: 'Large', text: 'Le sujet est aussi cherché dans le résumé. Vous recevez plus d’articles.' },
] as const
const chip = 'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2'

export default function AlertFields({ value, onChange, max }: Props) {
  const options = useVeilleOptions()
  const id = useId()
  const [keyword, setKeyword] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const sectorsFull = max !== -1 && value.categories.length >= max
  const keywordsFull = max !== -1 && value.keywords.length >= max
  const limit = max === -1 ? '' : ` (${max} au plus)`

  const addKeyword = () => {
    const word = keyword.trim()
    if (word.length < 2 || keywordsFull) return
    if (!value.keywords.some((item) => item.toLowerCase() === word.toLowerCase())) onChange({ ...value, keywords: [...value.keywords, word] })
    setKeyword('')
  }

  const query = isChosen(value) ? JSON.stringify({ keywords: value.keywords, categories: value.categories, scope: value.scope, zone: value.zone }) : ''
  useEffect(() => {
    setPreview(null)
    if (!query) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      veilleApi<unknown>('/api/veille/preview', 'POST', JSON.parse(query), controller.signal)
        .then((data) => setPreview(data as Preview)).catch(() => { /* aperçu facultatif */ })
    }, 500)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query])

  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="font-semibold text-slate-900">Votre activité{limit}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {options.sectors.map(({ key, label }) => {
            const on = value.categories.includes(key)
            return (
              <button key={key} type="button" aria-pressed={on} disabled={!on && sectorsFull}
                onClick={() => onChange({ ...value, categories: on ? value.categories.filter((item) => item !== key) : [...value.categories, key] })}
                className={`${chip} ${on ? 'border-orange-700 bg-orange-700 text-white' : 'border-slate-300 bg-white text-slate-800 hover:border-slate-500 disabled:opacity-40'}`}>
                {on && <Check className="h-4 w-4" aria-hidden="true" />}{label}
              </button>
            )
          })}
        </div>
      </fieldset>

      <div>
        <label htmlFor={`${id}-mot`} className="font-semibold text-slate-900">Mots-clés{limit}</label>
        <p id={`${id}-aide`} className="mt-1 text-sm text-slate-700">Le nom de votre entreprise, d’un concurrent, d’un produit ou d’une ville.</p>
        <div className="mt-3 flex !flex-nowrap gap-2">
          <input id={`${id}-mot`} aria-describedby={`${id}-aide`} value={keyword} maxLength={60} disabled={keywordsFull}
            onChange={(e) => setKeyword(e.target.value)} onBlur={addKeyword}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKeyword() } }}
            placeholder="Exemple : Comilog"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-base text-slate-900 focus:border-orange-700 focus:outline-none focus:ring-1 focus:ring-orange-700 disabled:bg-slate-100" />
          <button type="button" onClick={addKeyword} disabled={keywordsFull || keyword.trim().length < 2} aria-label="Ajouter le mot-clé"
            className="flex-shrink-0 rounded-lg bg-slate-900 px-4 text-white hover:bg-slate-700 disabled:opacity-40"><Plus className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        {value.keywords.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {value.keywords.map((word) => (
              <li key={word} className="inline-flex items-center gap-1 rounded-full bg-slate-200 py-1 pl-3.5 pr-1 text-sm text-slate-900">
                {word}
                <button type="button" aria-label={`Retirer ${word}`} onClick={() => onChange({ ...value, keywords: value.keywords.filter((item) => item !== word) })} className="rounded-full p-1.5 hover:bg-slate-300"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset>
        <legend className="font-semibold text-slate-900">Étendue</legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {SCOPES.map(({ key, title, text }) => (
            <label key={key} className={`flex !flex-nowrap cursor-pointer items-start gap-3 rounded-lg border p-4 ${value.scope === key ? 'border-orange-700 bg-orange-50' : 'border-slate-300 bg-white'}`}>
              <input type="radio" name={`${id}-etendue`} checked={value.scope === key} onChange={() => onChange({ ...value, scope: key })} className="mt-1 h-4 w-4 flex-shrink-0 accent-orange-700" />
              <span><span className="block font-medium text-slate-900">{title}</span><span className="mt-0.5 block text-sm text-slate-700">{text}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor={`${id}-zone`} className="font-semibold text-slate-900">Zone</label>
        <select id={`${id}-zone`} value={value.zone || ''} onChange={(e) => onChange({ ...value, zone: e.target.value || null })}
          className="mt-3 block w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 focus:border-orange-700 focus:outline-none focus:ring-1 focus:ring-orange-700">
          <option value="">Tout le Gabon</option>
          {options.zones.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
        </select>
        {value.zone && <p className="mt-2 text-sm text-slate-700">Seuls les articles qui citent cette province ou ses villes seront envoyés.</p>}
      </div>

      <div aria-live="polite" className="min-h-[3.5rem]">
        {query && (
          <div className="rounded-lg bg-slate-100 p-4">
            {!preview ? <p className="text-sm text-slate-700">Recherche des articles de la semaine…</p> : (
              <>
                <p className="font-medium text-slate-900">
                  {preview.count === 0 ? 'Aucun article ces 7 derniers jours. Élargissez votre choix pour recevoir des alertes.'
                    : `${preview.count} article${preview.count > 1 ? 's' : ''} ces 7 derniers jours, soit environ ${preview.perDay < 1 ? 'moins d’un' : Math.round(preview.perDay)} par jour`}
                </p>
                {preview.samples.length > 0 && <ul className="mt-2 space-y-1.5 text-sm text-slate-700">{preview.samples.slice(0, 3).map((item) => <li key={item.id} className="line-clamp-2">{item.title}</li>)}</ul>}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
