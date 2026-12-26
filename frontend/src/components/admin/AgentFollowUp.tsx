'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Radar, Target } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { AgentReport, REPORT_STATUS_STYLE, formatReportDate } from '@/lib/agent-reports'

const today = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Libreville' }).format(new Date())
const CLOSED = ['gagné', 'perdu', 'ne pas contacter']

interface ProspectSummary { statut: string; date_action: string | null }

/** Charge une liste ; `null` pendant le chargement, un texte si elle est indisponible. */
function useAdminList<T>(path: string, key: string): T[] | string | null {
  const [state, setState] = useState<T[] | string | null>(null)
  useEffect(() => {
    let active = true
    adminApi(path)
      .then((data) => { if (active) setState(data[key]) })
      .catch((e) => { if (active) setState((e as Error).message) })
    return () => { active = false }
  }, [path, key])
  return state
}

const Message = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sm text-gray-600">{children}</p>

/** Les deux fenêtres du tableau de bord qui suivent le travail des agents. */
export default function AgentFollowUp() {
  const prospects = useAdminList<ProspectSummary>('/prospects', 'prospects')
  const reports = useAdminList<AgentReport>('/agent-reports', 'reports')

  const count = (...statuses: string[]) => (Array.isArray(prospects)
    ? prospects.filter((p) => statuses.includes(p.statut)).length : 0)
  const due = Array.isArray(prospects)
    ? prospects.filter((p) => p.date_action && p.date_action <= today() && !CLOSED.includes(p.statut)).length : 0
  const waiting = Array.isArray(reports) ? reports.filter((r) => ['à lire', 'à traiter'].includes(r.statut)) : []

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="rounded-xl bg-white p-6 shadow-md">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Target className="h-5 w-5 text-orange-500" /> Prospection</h3>
          <Link href="/admin/prospection" className="text-sm text-orange-700 hover:underline">Voir la liste →</Link>
        </div>
        {prospects === null ? <Message>Chargement…</Message>
          : typeof prospects === 'string' ? <Message>{prospects}</Message>
            : prospects.length === 0 ? <Message>Aucun prospect pour le moment.</Message> : (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  ['Entreprises suivies', prospects.length],
                  ['À valider', count('à valider')],
                  ['Prêts à contacter', count('validé', 'e-mail prêt')],
                  ['Contactés', count('contacté', 'relancé', 'en discussion')],
                  ['Gagnés', count('gagné')],
                  ['À faire aujourd’hui', due],
                ].map(([label, value]) => (
                  <div key={label} className="flex flex-col-reverse rounded-lg bg-gray-50 p-3">
                    <dt className="text-sm text-gray-600">{label}</dt>
                    <dd className="text-2xl font-bold tabular-nums text-gray-900">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
      </section>

      <section className="rounded-xl bg-white p-6 shadow-md">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Radar className="h-5 w-5 text-orange-500" /> Veille des agents</h3>
          <Link href="/admin/veille-agents" className="text-sm text-orange-700 hover:underline">Tous les rapports →</Link>
        </div>
        {reports === null ? <Message>Chargement…</Message>
          : typeof reports === 'string' ? <Message>{reports}</Message>
            : waiting.length === 0 ? <Message>{reports.length === 0 ? 'Aucun rapport pour le moment.' : 'Tout est lu et traité.'}</Message> : (
              <ul className="divide-y">
                {waiting.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link href={`/admin/veille-agents/?rapport=${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded py-2.5 hover:bg-orange-50">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-gray-900">{r.titre}</span>
                        <span className="block text-sm text-gray-600">{formatReportDate(r.date_rapport)} · agent {r.agent}</span>
                      </span>
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${REPORT_STATUS_STYLE[r.statut] ?? ''}`}>{r.statut}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
      </section>
    </div>
  )
}
