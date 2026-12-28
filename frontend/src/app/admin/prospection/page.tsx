'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, CalendarClock, Copy, ExternalLink, Loader2, Mail, Plus, Printer, RefreshCw, Search, Target, Upload, X,
} from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import ProspectEmailTools from '@/components/admin/ProspectEmailTools'
import ProspectLetterTools from '@/components/admin/ProspectLetterTools'
import { LOGO_PATH } from '@/lib/prospect-email'
import { isLetterReady, printLetters } from '@/lib/prospect-letter'

interface Prospect {
  id: string
  entreprise: string
  secteur: string | null
  ville: string | null
  offre: string | null
  signal: string | null
  lien_signal: string | null
  date_signal: string | null
  contact_professionnel: string | null
  email_adresse?: string | null // absente tant que la migration n'est pas passée
  lien_contact: string | null
  note_sur_10: number | null
  statut: string
  dernier_contact: string | null
  prochaine_action: string | null
  date_action: string | null
  remarque: string | null
  site_web: string | null
  medias_vus: string | null
  emplacement: string | null
  email_objet: string | null
  email_texte: string | null
  decideur_nom: string | null
  decideur_poste: string | null
  decideur_linkedin: string | null
  decideur_note: string | null
  courrier_destinataire: string | null
  courrier_source: string | null
  courrier_objet: string | null
  courrier_texte: string | null
  historique: { date: string; de: string | null; vers: string }[]
}

type EditableField = Exclude<keyof Prospect, 'id' | 'historique'>
type Draft = Record<EditableField, string>

const FIELDS: EditableField[] = [
  'entreprise', 'secteur', 'ville', 'offre', 'signal', 'lien_signal', 'date_signal', 'contact_professionnel',
  'lien_contact', 'note_sur_10', 'statut', 'dernier_contact', 'prochaine_action', 'date_action', 'remarque',
  'site_web', 'medias_vus', 'emplacement', 'email_adresse', 'email_objet', 'email_texte',
  'decideur_nom', 'decideur_poste', 'decideur_linkedin', 'decideur_note',
  'courrier_destinataire', 'courrier_source', 'courrier_objet', 'courrier_texte',
]

const STATUS_STYLE: Record<string, string> = {
  'à valider': 'bg-gray-100 text-gray-700',
  'validé': 'bg-sky-100 text-sky-800',
  'e-mail prêt': 'bg-indigo-100 text-indigo-800',
  'contacté': 'bg-orange-100 text-orange-800',
  'relancé': 'bg-amber-100 text-amber-900',
  'en discussion': 'bg-yellow-100 text-yellow-900',
  'gagné': 'bg-green-100 text-green-800',
  'perdu': 'bg-gray-200 text-gray-600',
  'ne pas contacter': 'bg-red-100 text-red-800',
}
const STATUSES = Object.keys(STATUS_STYLE)
const CLOSED = ['gagné', 'perdu', 'ne pas contacter']
const EMAIL_ALLOWED = ['validé', 'e-mail prêt', 'contacté', 'relancé', 'en discussion', 'gagné']

const INPUT = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500'

const today = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Libreville' }).format(new Date())
const formatDate = (value: string | null) => (value ? value.slice(0, 10).split('-').reverse().join('/') : '')
const isDue = (p: Prospect) => !!p.date_action && p.date_action <= today() && !CLOSED.includes(p.statut)
const emailOf = (contact: string | null) => contact?.match(/[^\s<>,;:()]+@[^\s<>,;:()]+\.[a-z]{2,}/i)?.[0] ?? null
const EMAIL = /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i
/** Destinataire : l'adresse de la fiche, sinon celle du contact. Une adresse mal saisie n'est jamais remplacée en silence. */
const recipientOf = (p: Pick<Prospect, 'email_adresse' | 'contact_professionnel'>) => {
  const typed = p.email_adresse?.trim()
  if (typed) return EMAIL.test(typed) ? typed : null
  return emailOf(p.contact_professionnel)
}
const toDraft = (p: Prospect | null): Draft => Object.fromEntries(
  FIELDS.map((field) => [field, p ? String(p[field] ?? '') : field === 'statut' ? 'à valider' : ''])
) as Draft

const api = (path = '', init?: RequestInit) => adminApi(`/prospects${path}`, init)

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[status] ?? 'bg-gray-100 text-gray-700'}`}>
      {status}
    </span>
  )
}

export default function ProspectionPage() {
  const [prospects, setProspects] = useState<Prospect[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<{ text: string; warnings: string[] } | null>(null)
  const [importing, setImporting] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<string>('tous')
  const [opened, setOpened] = useState<Prospect | 'new' | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setProspects((await api()).prospects)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const importFile = async (file: File) => {
    setImporting(true)
    setReport(null)
    setError(null)
    try {
      const result = await api('/import', { method: 'POST', body: JSON.stringify({ csv: await file.text() }) })
      setReport({
        text: `Import terminé : ${result.added} ajoutée(s), ${result.completed} complétée(s), ${result.unchanged} sans changement.`,
        warnings: result.warnings,
      })
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setImporting(false)
    }
  }

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return prospects
      .filter((p) => filter === 'tous' || (filter === 'à faire' ? isDue(p) : p.statut === filter))
      .filter((p) => !query || [p.entreprise, p.secteur, p.ville, p.medias_vus, p.contact_professionnel, p.email_adresse, p.decideur_nom]
        .some((value) => value?.toLowerCase().includes(query)))
      .sort((a, b) => Number(isDue(b)) - Number(isDue(a))
        || Number(CLOSED.includes(a.statut)) - Number(CLOSED.includes(b.statut))
        || (b.note_sur_10 ?? -1) - (a.note_sur_10 ?? -1)
        || a.entreprise.localeCompare(b.entreprise, 'fr'))
  }, [prospects, search, filter])

  const letters = visible
    .filter((p) => !['perdu', 'ne pas contacter'].includes(p.statut) && p.courrier_source)
    .map((p) => ({ recipient: p.courrier_destinataire ?? '', subject: p.courrier_objet ?? '', text: p.courrier_texte ?? '' }))
    .filter(isLetterReady)
  const printAll = () => {
    setError(null)
    try {
      printLetters(letters, { logo: window.location.origin + LOGO_PATH, title: `Courriers Gabon Insight ${today()}` })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const count = (status: string) => prospects.filter((p) => p.statut === status).length
  const filters = [
    { key: 'tous', label: 'Tous', total: prospects.length },
    { key: 'à faire', label: 'À faire aujourd’hui', total: prospects.filter(isDue).length },
    ...STATUSES.map((status) => ({ key: status, label: status.charAt(0).toUpperCase() + status.slice(1), total: count(status) })),
  ]

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-[auto_1fr] items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Target className="h-5 w-5" /></div>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Prospection</h1>
            <p className="text-sm text-gray-600">Les annonceurs à contacter et où nous en sommes avec chacun.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={load} disabled={loading} aria-label="Actualiser la liste" className="rounded-lg border bg-white p-2.5 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => fileInput.current?.click()} disabled={importing} className="inline-flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Importer une liste
          </button>
          <button onClick={() => setOpened('new')} className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700">
            <Plus className="h-4 w-4" /> Ajouter
          </button>
          <input
            ref={fileInput} type="file" accept=".csv,text/csv" className="hidden" aria-label="Fichier de prospects"
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) importFile(file) }}
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {report && (
        <div role="status" className="mb-4 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900">
          <div className="grid grid-cols-[1fr_auto] items-start gap-4">
            <p className="font-semibold">{report.text}</p>
            <button onClick={() => setReport(null)} aria-label="Fermer"><X className="h-4 w-4" /></button>
          </div>
          {report.warnings.length > 0 && (
            <ul className="mt-2 max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-amber-900">
              {report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map(({ key, label, total }) => (
          <button
            key={key} onClick={() => setFilter(key)} aria-pressed={filter === key}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${filter === key
              ? 'border-gray-900 bg-gray-900 text-white'
              : key === 'à faire' && total > 0 ? 'border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
          >
            {label} <span className="font-bold tabular-nums">{total}</span>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un prospect" placeholder="Entreprise, secteur, média…" className={`${INPUT} pl-9`} />
        </div>
        {letters.length > 0 && (
          <button onClick={printAll} title="Les courriers de la liste affichée, avec une adresse vérifiable" className="inline-flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
            <Printer className="h-4 w-4" /> {letters.length === 1 ? 'Imprimer le courrier affiché' : `Imprimer les ${letters.length} courriers affichés`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border bg-white">
        {visible.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-gray-600">
            {loading ? 'Chargement…'
              : error ? 'La liste n’a pas pu être chargée.'
                : prospects.length === 0 ? 'Aucun prospect pour le moment. Importez une liste ou ajoutez une entreprise.'
                  : 'Aucun prospect ne correspond à ce filtre.'}
          </p>
        ) : (
          <ul className="divide-y">
            {visible.map((p) => (
              <li key={p.id}>
                <button onClick={() => setOpened(p)} className="grid w-full gap-x-6 gap-y-2 px-5 py-4 text-left hover:bg-orange-50/60 focus:outline-none focus-visible:bg-orange-50 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,2fr)_8.5rem] md:items-center">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-gray-900">{p.entreprise}</span>
                    <span className="block truncate text-sm text-gray-600">
                      {[p.secteur, p.ville, p.note_sur_10 !== null && `${String(p.note_sur_10).replace('.', ',')}/10`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="block truncate text-gray-800">{p.medias_vus ? `Vu sur ${p.medias_vus}` : p.signal || 'Origine non renseignée'}</span>
                    <span className="block truncate text-gray-600">{[p.decideur_nom, p.contact_professionnel].filter(Boolean).join(' · ') || 'Contact à trouver'}</span>
                    {!recipientOf(p) && <span className="block font-medium text-amber-800">Sans adresse e-mail</span>}
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="block truncate text-gray-800">{p.prochaine_action || 'Aucune action prévue'}</span>
                    {p.date_action && (
                      <span className={`flex items-center gap-1 ${isDue(p) ? 'font-semibold text-orange-700' : 'text-gray-600'}`}>
                        <CalendarClock className="h-3.5 w-3.5" /> {formatDate(p.date_action)}
                      </span>
                    )}
                  </span>
                  <span className="md:text-right"><StatusBadge status={p.statut} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {opened && (
        <ProspectPanel
          key={opened === 'new' ? 'new' : opened.id}
          prospect={opened === 'new' ? null : opened}
          onClose={() => setOpened(null)}
          onSaved={(saved) => {
            setProspects((list) => (list.some((p) => p.id === saved.id)
              ? list.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...list]))
            setOpened(null)
          }}
        />
      )}
    </div>
  )
}

function ProspectPanel({ prospect, onClose, onSaved }: {
  prospect: Prospect | null
  onClose: () => void
  onSaved: (prospect: Prospect) => void
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(prospect))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)

  const initial = useMemo(() => toDraft(prospect), [prospect])
  const changed = FIELDS.filter((field) => draft[field] !== initial[field])
  const set = (field: EditableField, value: string) => {
    setConfirmClose(false)
    setDraft((current) => ({ ...current, [field]: value }))
  }

  const close = useCallback(() => {
    if (changed.length > 0 && !confirmClose) setConfirmClose(true)
    else onClose()
  }, [changed.length, confirmClose, onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (changed.length === 0) { onClose(); return }
    setSaving(true)
    setError(null)
    try {
      const body = JSON.stringify(Object.fromEntries(changed.map((field) => [field, draft[field]])))
      const data = prospect
        ? await api(`/${prospect.id}`, { method: 'PUT', body })
        : await api('', { method: 'POST', body })
      onSaved(data.prospect)
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  const address = recipientOf(draft)
  const canWrite = !!address && !!draft.email_texte && EMAIL_ALLOWED.includes(draft.statut)
  const mailto = canWrite
    ? `mailto:${encodeURIComponent(address).replace('%40', '@')}?subject=${encodeURIComponent(draft.email_objet)}&body=${encodeURIComponent(draft.email_texte.replace(/\r?\n/g, '\r\n'))}`
    : undefined

  const field = (name: EditableField, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      <input value={draft[name]} onChange={(e) => set(name, e.target.value)} className={INPUT} {...props} />
    </label>
  )
  const area = (name: EditableField, label: string, rows: number) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      <textarea value={draft[name]} onChange={(e) => set(name, e.target.value)} rows={rows} className={INPUT} />
    </label>
  )
  const link = (value: string | null | undefined, label: string) => (value && /^https?:\/\//.test(value) ? (
    <a href={value} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-orange-700 hover:underline">
      {label} <ExternalLink className="h-3.5 w-3.5" />
    </a>
  ) : null)

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={close}>
      <form
        onSubmit={save} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="fiche-titre"
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b px-6 py-4">
          <div className="min-w-0">
            <h2 id="fiche-titre" className="truncate text-xl font-bold text-gray-900">{prospect?.entreprise ?? 'Nouveau prospect'}</h2>
            <div className="mt-1 flex flex-wrap gap-4">
              {link(prospect?.lien_signal, 'Voir la publicité')}
              {link(prospect?.lien_contact, 'Source du contact')}
              {link(prospect?.site_web, 'Site')}
            </div>
          </div>
          <button type="button" onClick={close} aria-label="Fermer la fiche" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 space-y-8 overflow-y-auto px-6 py-5">
          <section className="space-y-4">
            <h3 className="font-bold text-gray-900">Suivi</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-gray-700">Statut</span>
                <select value={draft.statut} onChange={(e) => set('statut', e.target.value)} className={INPUT}>
                  {STATUSES.map((status) => <option key={status}>{status}</option>)}
                </select>
              </label>
              {field('dernier_contact', 'Dernier contact', { type: 'date' })}
              {field('prochaine_action', 'Prochaine action', { placeholder: 'Ex. relancer par e-mail' })}
              {field('date_action', 'À faire le', { type: 'date' })}
            </div>
            <p className="text-sm text-gray-600">Choisissez « contacté » ou « relancé » seulement après l’envoi : la date du jour est alors notée.</p>
            {area('remarque', 'Notes', 3)}
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-gray-900">Personne à contacter</h3>
              {link(draft.decideur_linkedin, 'Ouvrir le profil LinkedIn')}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {field('decideur_nom', 'Nom')}
              {field('decideur_poste', 'Poste')}
            </div>
            {field('decideur_linkedin', 'Profil LinkedIn')}
            {area('decideur_note', 'Fiabilité et autres pistes', 3)}
          </section>

          <section className="space-y-4">
            <h3 className="font-bold text-gray-900">E-mail</h3>
            <div>
              {field('email_adresse', 'Adresse e-mail', { type: 'email', autoComplete: 'off' })}
              {!draft.email_adresse.trim() && (
                <p className="mt-1 text-sm text-gray-600">
                  {address ? `Champ vide : le brouillon ira à ${address}, l’adresse notée dans le contact professionnel.` : 'Aucune adresse pour cette entreprise.'}
                </p>
              )}
            </div>
            {field('contact_professionnel', 'Contact professionnel publié par l’entreprise')}
            {field('email_objet', 'Objet')}
            {area('email_texte', 'Texte exact', 9)}
            <div className="flex flex-wrap gap-2">
              <button
                type="button" disabled={!draft.email_texte}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(draft.email_texte)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  } catch { setError('La copie est bloquée par le navigateur : sélectionnez le texte à la main.') }
                }}
                className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                <Copy className="h-4 w-4" /> {copied ? 'Copié' : 'Copier le texte'}
              </button>
              {mailto && (
                <a href={mailto} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  <Mail className="h-4 w-4" /> Ouvrir sans mise en forme
                </a>
              )}
            </div>
            <ProspectEmailTools company={draft.entreprise} to={address} subject={draft.email_objet} text={draft.email_texte} canWrite={canWrite} />
            <p className="text-sm text-gray-600">
              {mailto ? 'Rien ne part d’ici : vous relisez et envoyez depuis votre messagerie.'
                : draft.statut === 'ne pas contacter' ? 'Cette entreprise ne doit pas être contactée.'
                  : 'Pour préparer le brouillon, il faut une adresse, un texte et un prospect validé.'}
            </p>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-gray-900">Courrier à imprimer</h3>
              {link(draft.courrier_source, 'Source de l’adresse')}
            </div>
            <ProspectLetterTools
              company={draft.entreprise} recipient={draft.courrier_destinataire} source={draft.courrier_source}
              subject={draft.courrier_objet} text={draft.courrier_texte}
            />
            {area('courrier_destinataire', 'Destinataire et adresse, une ligne par ligne imprimée', 5)}
            {field('courrier_source', 'Lien où l’adresse est publiée')}
            {field('courrier_objet', 'Objet du courrier')}
            {area('courrier_texte', 'Texte du courrier', 9)}
          </section>

          <section className="space-y-4">
            <h3 className="font-bold text-gray-900">Entreprise</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {field('entreprise', 'Nom', { required: true })}
              {field('secteur', 'Secteur')}
              {field('ville', 'Ville')}
              {field('note_sur_10', 'Note sur 10', { type: 'number', min: 0, max: 10, step: 0.5 })}
              {field('medias_vus', 'Médias où la pub a été vue')}
              {field('emplacement', 'Emplacement')}
              {field('offre', 'Offre à proposer')}
              {field('date_signal', 'Pub vue le', { type: 'date' })}
            </div>
            {area('signal', 'Ce que nous avons vu', 2)}
            {field('lien_signal', 'Lien de la publicité')}
            {field('lien_contact', 'Lien où le contact est publié')}
            {field('site_web', 'Site de l’entreprise')}
          </section>

          {prospect && prospect.historique.length > 0 && (
            <section>
              <h3 className="mb-3 font-bold text-gray-900">Historique</h3>
              <ol className="space-y-2 text-sm text-gray-700">
                {[...prospect.historique].reverse().map((step) => (
                  <li key={step.date} className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-gray-600">
                      {new Date(step.date).toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' })}
                    </span>
                    {step.de && <><StatusBadge status={step.de} /> puis</>} <StatusBadge status={step.vers} />
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className="border-t px-6 py-4">
          {error && <p role="alert" className="mb-3 text-sm font-medium text-red-700">{error}</p>}
          {confirmClose && <p role="alert" className="mb-3 text-sm font-medium text-orange-800">Des changements ne sont pas enregistrés.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="rounded-lg border px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              {confirmClose ? 'Fermer sans enregistrer' : 'Fermer'}
            </button>
            <button type="submit" disabled={saving || changed.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-5 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
