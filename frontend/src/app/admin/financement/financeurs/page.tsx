'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eye, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import DossierFormatEditor, { type DossierFormat } from '@/components/financement/DossierFormatEditor'
import { financeApi, formatFcfa, openPdf, PARTNER_TYPES } from '@/lib/financement'

interface Partner {
  id: string
  name: string
  type: string
  contact_name: string | null
  email: string | null
  phone: string | null
  website: string | null
  min_amount: number | null
  max_amount: number | null
  sectors: string[] | null
  conditions: string | null
  notes: string | null
  status: 'prospect' | 'active' | 'paused'
  show_publicly: boolean
  dossier_format?: DossierFormat | null
  dossiers: number
  accords: number
}

const STATUS = {
  prospect: { label: 'À contacter', chip: 'bg-slate-100 text-slate-700' },
  active: { label: 'Actif', chip: 'bg-emerald-100 text-emerald-800' },
  paused: { label: 'En pause', chip: 'bg-amber-100 text-amber-800' },
}

const EMPTY = {
  name: '', type: 'banque', status: 'prospect', contact_name: '', email: '', phone: '', website: '',
  min_amount: '', max_amount: '', sectors: '', conditions: '', notes: '', show_publicly: false,
  dossier_format: {} as DossierFormat,
}
type Form = typeof EMPTY

const field = 'w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white'

export default function FinanceursPage() {
  const [partners, setPartners] = useState<Partner[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setPartners((await financeApi<{ partners: Partner[] }>('/admin/partners')).partners)
    } catch (e: any) {
      setError(e.message)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const edit = (p: Partner) => {
    setEditId(p.id)
    setError(null)
    setForm({
      name: p.name, type: p.type, status: p.status, contact_name: p.contact_name || '', email: p.email || '',
      phone: p.phone || '', website: p.website || '', min_amount: p.min_amount?.toString() || '',
      max_amount: p.max_amount?.toString() || '', sectors: (p.sectors || []).join(', '),
      conditions: p.conditions || '', notes: p.notes || '', show_publicly: p.show_publicly, dossier_format: p.dossier_format || {},
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    setError(null)
    try {
      const num = (v: string) => (v.trim() ? Number(v.replace(/\s/g, '')) : null)
      await financeApi(editId ? `/admin/partners/${editId}` : '/admin/partners', {
        method: editId ? 'PATCH' : 'POST',
        body: {
          ...form, min_amount: num(form.min_amount), max_amount: num(form.max_amount),
          sectors: form.sectors.split(',').map(s => s.trim()).filter(Boolean),
        },
      })
      setForm(null)
      setEditId(null)
      await load()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const example = async () => {
    if (!form) return
    setError(null)
    try {
      await openPdf('/admin/dossier-format/exemple', { name: form.name, dossier_format: form.dossier_format })
    } catch (e: any) {
      setError(e.message)
    }
  }

  const importFile = async (file: File) => {
    setError(null)
    setNotice(null)
    try {
      let json: any
      try { json = JSON.parse(await file.text()) } catch { throw new Error("Ce fichier n'est pas un fichier de fiches (.json).") }
      const r = await financeApi('/admin/partners/import', { method: 'POST', body: { partners: Array.isArray(json) ? json : json?.partners } })
      setNotice(`${r.created} fiche(s) ajoutée(s), ${r.updated} mise(s) à jour. Les nouvelles sont « À contacter ».`)
      await load()
    } catch (e: any) {
      setError(e.message)
    }
  }

  const remove = async (p: Partner) => {
    if (!confirm(`Supprimer « ${p.name} » du portefeuille ?`)) return
    setError(null)
    try {
      await financeApi(`/admin/partners/${p.id}`, { method: 'DELETE' })
      await load()
    } catch (e: any) {
      setError(e.message)
    }
  }

  const input = (key: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm">
      <span className="block mb-1 font-medium text-slate-700">{label}</span>
      <input {...props} value={form![key] as string} onChange={e => setForm({ ...form!, [key]: e.target.value })} className={field} />
    </label>
  )

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      <div className="bg-gradient-to-br from-[#697357] to-[#4d553e] rounded-2xl p-5 sm:p-6 mb-5 text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs opacity-80">Gabon Insight Project</p>
          <h1 className="text-xl sm:text-2xl font-bold">Portefeuille de financeurs</h1>
          <p className="text-sm opacity-90">Banques, microfinances et investisseurs à qui vous présentez les dossiers.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        <label className="inline-flex items-center gap-2 border border-white/60 font-semibold px-4 py-2 rounded-lg text-sm cursor-pointer focus-within:ring-2 focus-within:ring-white">
          <Upload className="w-4 h-4" /> Importer des fiches
          <input type="file" accept="application/json,.json" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = '' }} />
        </label>
        <button
          onClick={() => { setForm(EMPTY); setEditId(null); setError(null) }}
          className="inline-flex items-center gap-2 bg-white text-[#4d553e] font-semibold px-4 py-2 rounded-lg text-sm"
        >
          <Plus className="w-4 h-4" /> Ajouter un financeur
        </button>
        </div>
      </div>

      {error && <p role="alert" className="mb-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-3 text-sm">{error}</p>}

      {notice && <p role="status" className="mb-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm">{notice}</p>}

      {form && (
        <form onSubmit={save} className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
          <h2 className="font-bold text-slate-900 mb-4">{editId ? 'Modifier le financeur' : 'Nouveau financeur'}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {input('name', 'Nom', { required: true, maxLength: 200 })}
            <label className="block text-sm">
              <span className="block mb-1 font-medium text-slate-700">Type</span>
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className={field}>
                {Object.entries(PARTNER_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="block mb-1 font-medium text-slate-700">Statut</span>
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className={field}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            {input('contact_name', 'Contact')}
            {input('email', 'E-mail', { type: 'email' })}
            {input('phone', 'Téléphone', { type: 'tel' })}
            {input('min_amount', 'Montant minimum (FCFA)', { inputMode: 'numeric', pattern: '[0-9 ]*' })}
            {input('max_amount', 'Montant maximum (FCFA)', { inputMode: 'numeric', pattern: '[0-9 ]*' })}
            {input('website', 'Site web', { type: 'url', placeholder: 'https://' })}
          </div>
          <div className="grid gap-4 mt-4">
            {input('sectors', 'Secteurs financés, séparés par des virgules (vide = tous)')}
            <label className="block text-sm">
              <span className="block mb-1 font-medium text-slate-700">Conditions connues (taux, garanties, apport)</span>
              <textarea rows={2} value={form.conditions} onChange={e => setForm({ ...form, conditions: e.target.value })} className={field} />
            </label>
            <label className="block text-sm">
              <span className="block mb-1 font-medium text-slate-700">Notes internes</span>
              <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className={field} />
            </label>
            <label className="grid grid-cols-[auto_1fr] items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={form.show_publicly} onChange={e => setForm({ ...form, show_publicly: e.target.checked })} />
              Afficher son nom sur le site public. Cochez seulement avec son accord écrit.
            </label>
          </div>
          <DossierFormatEditor value={form.dossier_format} onChange={dossier_format => setForm({ ...form, dossier_format })} />
          <div className="flex flex-wrap gap-3 mt-5">
            <button disabled={saving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#697357] hover:bg-[#4d553e] disabled:opacity-50 text-white text-sm font-semibold">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />} Enregistrer
            </button>
            <button type="button" onClick={() => setForm(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Annuler</button>
            <button type="button" onClick={example} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-sm">
              <Eye className="w-4 h-4" /> Voir un exemple de dossier
            </button>
          </div>
        </form>
      )}

      {!partners && !error && <Loader2 className="w-6 h-6 animate-spin text-slate-400 mx-auto my-12" />}
      {partners?.length === 0 && !form && (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-slate-600">
          <p className="font-semibold text-slate-900 mb-1">Votre portefeuille est vide</p>
          <p className="text-sm">Ajoutez un premier financeur, puis passez-le en « Actif » pour pouvoir lui présenter un dossier.</p>
        </div>
      )}

      {!!partners?.length && (
        <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {partners.map(p => (
            <li key={p.id} className="p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex-1 min-w-[200px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{p.name}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS[p.status].chip}`}>{STATUS[p.status].label}</span>
                  {!p.dossier_format?.sections?.length && !p.dossier_format?.documents?.length && <span className="text-xs text-slate-500">format standard</span>}
                  {p.show_publicly && p.status === 'active' && <span className="text-xs text-slate-500">visible sur le site</span>}
                </div>
                <div className="text-sm text-slate-600">
                  {PARTNER_TYPES[p.type]}{p.contact_name ? ` · ${p.contact_name}` : ''}{p.email ? ` · ${p.email}` : ''}
                </div>
              </div>
              <div className="text-sm text-slate-600">
                {p.min_amount == null && p.max_amount == null
                  ? 'Tous montants'
                  : p.max_amount == null ? `Dès ${formatFcfa(p.min_amount)}`
                  : p.min_amount == null ? `Jusqu'à ${formatFcfa(p.max_amount)}`
                  : `${formatFcfa(p.min_amount)} à ${formatFcfa(p.max_amount)}`}
              </div>
              <div className="text-sm text-slate-600 tabular-nums">{p.dossiers} dossier{p.dossiers > 1 ? 's' : ''} · {p.accords} accord{p.accords > 1 ? 's' : ''}</div>
              <div className="flex gap-1">
                <button onClick={() => edit(p)} aria-label={`Modifier ${p.name}`} className="p-2 rounded-lg hover:bg-slate-100"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => remove(p)} aria-label={`Supprimer ${p.name}`} className="p-2 rounded-lg hover:bg-rose-50 text-rose-700"><Trash2 className="w-4 h-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
