'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, Loader2, Radar, RefreshCw, Search, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { adminApi } from '@/lib/admin-api'
import {
  AgentReport, AgentReportDetail, REPORT_STATUS_STYLE, REPORT_TYPES, formatReportDate,
} from '@/lib/agent-reports'

const INPUT = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500'
const STATUSES = Object.keys(REPORT_STATUS_STYLE)
const OPEN = ['à lire', 'à traiter']
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Les images sont écartées : un rapport peut citer des pages extérieures, l'admin n'a pas à les charger. */
const MARKDOWN: Record<string, (props: { children?: ReactNode; href?: string; alt?: string }) => ReactNode> = {
  h1: ({ children }) => <h3 className="mb-3 mt-6 text-lg font-bold text-gray-900 first:mt-0">{children}</h3>,
  h2: ({ children }) => <h4 className="mb-2 mt-6 font-bold text-gray-900">{children}</h4>,
  h3: ({ children }) => <h5 className="mb-2 mt-4 font-semibold text-gray-900">{children}</h5>,
  p: ({ children }) => <p className="my-3">{children}</p>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 list-decimal space-y-1 pl-5">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="my-3 border-l-4 border-orange-200 pl-4 text-gray-700">{children}</blockquote>,
  hr: () => <hr className="my-6" />,
  code: ({ children }) => <code className="break-words rounded bg-gray-100 px-1 py-0.5 text-[0.85em]">{children}</code>,
  pre: ({ children }) => <pre className="my-3 overflow-x-auto whitespace-pre-wrap rounded-lg bg-gray-100 p-3">{children}</pre>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-words font-medium text-orange-700 hover:underline">{children}</a>
  ),
  table: ({ children }) => <div className="my-4 overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm">{children}</table></div>,
  th: ({ children }) => <th className="bg-gray-50 px-3 py-2 font-semibold text-gray-900">{children}</th>,
  td: ({ children }) => <td className="min-w-[7rem] border-t px-3 py-2 align-top">{children}</td>,
  img: ({ alt }) => (alt ? <span className="text-gray-600">[image : {alt}]</span> : null),
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${REPORT_STATUS_STYLE[status] ?? 'bg-gray-100 text-gray-700'}`}>
      {status}
    </span>
  )
}

function Filters({ value, onChange, options }: {
  value: string
  onChange: (key: string) => void
  options: { key: string; label: string; total: number }[]
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(({ key, label, total }) => (
        <button
          key={key} onClick={() => onChange(key)} aria-pressed={value === key}
          className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${value === key
            ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
        >
          {label} <span className="font-bold tabular-nums">{total}</span>
        </button>
      ))}
    </div>
  )
}

export default function AgentReportsPage() {
  const [reports, setReports] = useState<AgentReport[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [type, setType] = useState('tous')
  const [status, setStatus] = useState('tous')
  const [openedId, setOpenedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setReports((await adminApi('/agent-reports')).reports)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Lien direct depuis le tableau de bord : /admin/veille-agents/?rapport=<id>
  useEffect(() => { setOpenedId(new URLSearchParams(window.location.search).get('rapport')) }, [])

  const close = useCallback(() => {
    setOpenedId(null)
    if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [])

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return reports.filter((r) => (type === 'tous' || r.type === type)
      && (status === 'tous' || r.statut === status)
      && (!query || [r.titre, r.resume, r.agent, r.note].some((value) => value?.toLowerCase().includes(query))))
  }, [reports, search, type, status])

  const typeOptions = [
    { key: 'tous', label: 'Tous les sujets', total: reports.length },
    ...Object.entries(REPORT_TYPES)
      .map(([key, label]) => ({ key, label, total: reports.filter((r) => r.type === key).length }))
      .filter(({ total }) => total > 0),
  ]
  const statusOptions = [
    { key: 'tous', label: 'Tous', total: reports.length },
    ...STATUSES.map((key) => ({ key, label: capitalize(key), total: reports.filter((r) => r.statut === key).length })),
  ]

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-[auto_1fr] items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Radar className="h-5 w-5" /></div>
          <div>
            <h1 className="text-2xl font-extrabold text-gray-900">Veille des agents</h1>
            <p className="text-sm text-gray-600">Ce que les agents ont relevé, et ce que vous en avez fait.</p>
          </div>
        </div>
        <button onClick={load} disabled={loading} aria-label="Actualiser la liste" className="rounded-lg border bg-white p-2.5 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="mb-4 space-y-3">
        <Filters value={status} onChange={setStatus} options={statusOptions} />
        {typeOptions.length > 2 && <Filters value={type} onChange={setType} options={typeOptions} />}
      </div>

      <div className="relative mb-4 max-w-md">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un rapport" placeholder="Titre, agent, note…" className={`${INPUT} pl-9`} />
      </div>

      <div className="overflow-hidden rounded-2xl border bg-white">
        {visible.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-gray-600">
            {loading ? 'Chargement…'
              : error ? 'La liste n’a pas pu être chargée.'
                : reports.length === 0 ? 'Aucun rapport pour le moment. Les agents les déposent ici à la fin de leur travail.'
                  : 'Aucun rapport ne correspond à ce filtre.'}
          </p>
        ) : (
          <ul className="divide-y">
            {visible.map((r) => (
              <li key={r.id}>
                <button onClick={() => setOpenedId(r.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-1 px-5 py-4 text-left hover:bg-orange-50/60 focus:outline-none focus-visible:bg-orange-50">
                  <span className="min-w-0">
                    <span className={`block text-gray-900 ${OPEN.includes(r.statut) ? 'font-semibold' : ''}`}>{r.titre}</span>
                    {r.resume && <span className="mt-1 line-clamp-2 block text-sm text-gray-700">{r.resume}</span>}
                    <span className="mt-1 block text-sm text-gray-600">
                      {[formatReportDate(r.date_rapport), REPORT_TYPES[r.type] ?? r.type, `agent ${r.agent}`].join(' · ')}
                    </span>
                    {r.note && <span className="mt-1 block truncate text-sm text-gray-800">Votre note : {r.note}</span>}
                  </span>
                  <StatusBadge status={r.statut} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {openedId && (
        <ReportPanel
          key={openedId} id={openedId} onClose={close}
          onSaved={(saved) => setReports((list) => list.map((r) => (r.id === saved.id ? { ...r, ...saved } : r)))}
        />
      )}
    </div>
  )
}

function ReportPanel({ id, onClose, onSaved }: {
  id: string
  onClose: () => void
  onSaved: (report: AgentReportDetail) => void
}) {
  const [report, setReport] = useState<AgentReportDetail | null>(null)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const noteChanged = !!report && note.trim() !== (report.note ?? '')

  useEffect(() => {
    let active = true
    adminApi(`/agent-reports/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!active) return
        setReport(data.report)
        setNote(data.report.note ?? '')
      })
      .catch((e) => { if (active) setError((e as Error).message) })
    return () => { active = false }
  }, [id])

  const close = useCallback(() => {
    if (noteChanged && !confirmClose) setConfirmClose(true)
    else onClose()
  }, [noteChanged, confirmClose, onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const save = async (changes: { statut?: string; note?: string }) => {
    setSaving(true)
    setError(null)
    try {
      const data = await adminApi(`/agent-reports/${id}`, { method: 'PUT', body: JSON.stringify(changes) })
      setReport(data.report)
      setConfirmClose(false)
      onSaved(data.report)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={close}>
      <div
        onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="rapport-titre"
        className="flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b px-6 py-4">
          <div className="min-w-0">
            <h2 id="rapport-titre" className="text-xl font-bold text-gray-900">{report?.titre ?? 'Rapport'}</h2>
            {report && (
              <p className="mt-1 text-sm text-gray-600">
                {[formatReportDate(report.date_rapport), REPORT_TYPES[report.type] ?? report.type, `agent ${report.agent}`].join(' · ')}
              </p>
            )}
          </div>
          <button type="button" onClick={close} aria-label="Fermer le rapport" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 text-[0.95rem] leading-relaxed text-gray-800">
          {report ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>{report.contenu}</ReactMarkdown>
            : !error && <Loader2 className="mx-auto mt-12 h-6 w-6 animate-spin text-orange-500" aria-label="Chargement" />}
        </div>

        <div className="space-y-3 border-t bg-gray-50 px-6 py-4">
          {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
          {report && (
            <>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Suivi du rapport">
                {STATUSES.map((status) => (
                  <button
                    key={status} type="button" disabled={saving} aria-pressed={report.statut === status}
                    onClick={() => save({ statut: status })}
                    className={`rounded-full border px-3 py-1.5 text-sm font-semibold disabled:opacity-60 ${report.statut === status
                      ? `border-gray-900 ${REPORT_STATUS_STYLE[status]}` : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'}`}
                  >
                    {capitalize(status)}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-gray-700">Votre note</span>
                  <textarea value={note} onChange={(e) => { setNote(e.target.value); setConfirmClose(false) }} rows={2} maxLength={5000} className={INPUT} />
                </label>
                <button
                  type="button" disabled={saving || !noteChanged} onClick={() => save({ note })}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  Enregistrer
                </button>
              </div>
              {confirmClose && (
                <p role="alert" className="text-sm font-medium text-orange-800">
                  Votre note n’est pas enregistrée.{' '}
                  <button type="button" onClick={onClose} className="underline">Fermer sans enregistrer</button>
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
