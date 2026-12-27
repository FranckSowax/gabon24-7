'use client'

/** Ce que suit une veille : activités, mots-clés, étendue et zone, avec le volume d'articles attendu. */
import { useEffect, useId, useState } from 'react'
import {
  Banknote, Check, Cpu, Droplets, FileText, GraduationCap, HardHat, HeartPulse, Landmark, Leaf, LucideIcon, Palette, Gem, Plus,
  Scale, ShoppingBasket, Sprout, TreePine, Trophy, Truck, Users, X, Zap,
} from 'lucide-react'
import { isChosen, useVeilleOptions, VeilleAlert, veilleApi } from '@/lib/veille'

interface Preview { count: number; perDay: number; samples: { id: string; title: string; media: string | null }[] }
interface Props { value: VeilleAlert; onChange: (alert: VeilleAlert) => void; /** Activités et mots-clés permis ; -1 : illimité */ max: number }

const SCOPES = [
  { key: 'precis', title: 'Précis', text: 'Le sujet est dans le titre ou les mots-clés de l’article.' },
  { key: 'large', title: 'Large', text: 'Le sujet est aussi cherché dans le résumé. Vous recevez plus d’articles.' },
] as const
const ICONS: Record<string, LucideIcon> = {
  agriculture: Sprout, bois: TreePine, banque: Banknote, btp: HardHat, commerce: ShoppingBasket, marches: FileText, education: GraduationCap,
  emploi: Users, energie: Zap, environnement: Leaf, justice: Scale, mines: Gem, petrole: Droplets, politique: Landmark, sante: HeartPulse,
  sport: Trophy, numerique: Cpu, culture: Palette, transport: Truck,
}
const card = 'flex !flex-nowrap items-center gap-3 rounded-lg border px-3.5 py-3 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2'
const cardState = (on: boolean) => on ? 'border-orange-700 bg-orange-50 font-semibold text-slate-900 ring-1 ring-orange-700' : 'border-slate-300 bg-white text-slate-800 hover:border-slate-500 disabled:opacity-40'

export default function AlertFields({ value, onChange, max }: Props) {
  const options = useVeilleOptions()
  const id = useId()
  const [keyword, setKeyword] = useState('')
  const [otherOpen, setOtherOpen] = useState(false)
  const other = otherOpen || value.other_activity !== null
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

  const query = isChosen(value) ? JSON.stringify({ keywords: value.keywords, categories: value.categories, other_activity: value.other_activity, scope: value.scope, zone: value.zone }) : ''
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
        <legend className="font-semibold text-slate-900">Votre activité</legend>
        <p className="mt-1 text-sm text-slate-700" aria-live="polite">
          {max === -1 ? 'Choisissez-en autant que vous voulez.' : `${value.categories.length} sur ${max} choisie${value.categories.length > 1 ? 's' : ''}.`}
        </p>
        {Array.from(new Set(options.sectors.map((item) => item.group || ''))).map((group) => (
          <div key={group} className="mt-5">
            {group && <h3 className="text-sm font-medium text-slate-700">{group}</h3>}
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {options.sectors.filter((item) => (item.group || '') === group).map(({ key, label }) => {
                const on = value.categories.includes(key)
                const Icon = ICONS[key] || FileText
                return (
                  <button key={key} type="button" aria-pressed={on} disabled={!on && sectorsFull}
                    onClick={() => onChange({ ...value, categories: on ? value.categories.filter((item) => item !== key) : [...value.categories, key] })}
                    className={`${card} ${cardState(on)}`}>
                    <Icon className={`h-5 w-5 flex-shrink-0 ${on ? 'text-orange-700' : 'text-slate-600'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">{label}</span>
                    {on && <Check className="h-4 w-4 flex-shrink-0 text-orange-700" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
        <div className={`mt-5 rounded-lg border ${other ? 'border-orange-700 bg-orange-50 ring-1 ring-orange-700' : 'border-slate-300'}`}>
          <button type="button" aria-expanded={other}
            onClick={() => { if (other) { setOtherOpen(false); onChange({ ...value, other_activity: null }) } else setOtherOpen(true) }}
            className="flex w-full !flex-nowrap items-center gap-3 rounded-lg px-3.5 py-3 text-left text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700">
            {other ? <Check className="h-5 w-5 flex-shrink-0 text-orange-700" aria-hidden="true" /> : <Plus className="h-5 w-5 flex-shrink-0 text-slate-600" aria-hidden="true" />}
            <span className={other ? 'font-semibold' : ''}>Autre activité</span>
          </button>
          {other && (
            <div className="px-3.5 pb-4">
              <label htmlFor={`${id}-autre`} className="text-sm text-slate-800">Décrivez-la en quelques mots</label>
              <input id={`${id}-autre`} autoFocus={!value.other_activity} value={value.other_activity || ''} maxLength={80} placeholder="Exemple : boulangerie et pâtisserie"
                onChange={(e) => { setOtherOpen(true); onChange({ ...value, other_activity: e.target.value || null }) }}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 focus:border-orange-700 focus:outline-none focus:ring-1 focus:ring-orange-700" />
            </div>
          )}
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
