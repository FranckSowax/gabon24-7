export interface AgentReport {
  id: string
  reference: string
  agent: string
  type: string
  titre: string
  resume: string | null
  date_rapport: string
  statut: string
  note: string | null
}

export interface AgentReportDetail extends AgentReport {
  contenu: string
  historique: { date: string; de: string | null; vers: string }[]
}

export const REPORT_TYPES: Record<string, string> = {
  surveillance: 'Pannes et surveillance',
  'marché': 'Marché et concurrents',
  prospection: 'Prospection',
  'actualité': 'Actualité et Brief',
  chiffres: 'Chiffres',
  'contrôle': 'Contrôles',
  autre: 'Autres',
}

export const REPORT_STATUS_STYLE: Record<string, string> = {
  'à lire': 'bg-orange-100 text-orange-800',
  'à traiter': 'bg-yellow-100 text-yellow-900',
  'traité': 'bg-green-100 text-green-800',
  'sans suite': 'bg-gray-200 text-gray-600',
}

export const formatReportDate = (value: string) => value.slice(0, 10).split('-').reverse().join('/')
