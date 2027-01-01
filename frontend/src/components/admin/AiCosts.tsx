'use client'

import { useEffect, useState } from 'react'
import { API_URL } from '@/lib/api-config'

interface ServiceCost {
  service: string
  models: string[]
  calls: number
  failed: number
  unpriced: number
  cost_usd: number
}

interface Usage {
  usd_xaf: number
  calls: number
  cost_usd: number
  truncated: boolean
  services: ServiceCost[]
}

const LABELS: Record<string, string> = {
  resume_article: 'Résumé des articles',
  cv_reformulation: 'Reformulation de CV',
  phrase_collecte: 'Résumé en une phrase (collecte)',
  idees_whatsapp: 'Idées business WhatsApp',
  bot_whatsapp: 'Bot WhatsApp',
  automatique: 'Autres tâches automatiques',
  project_creation: 'Création de projet',
  business_plan: 'Business plan',
  action_plan: "Plan d'action",
  generate_document: 'Document',
  motivation_letter: 'Courrier',
  cv: 'CV moderne',
  skill_test: 'Test de compétences',
  custom_training: 'Formation sur mesure',
  actu_resume: 'Actu++ résumé',
  actu_synthese: 'Actu++ synthèse',
  actu_fiche: 'Actu++ fiche',
  chat_message: 'Conseiller IA',
  illustration_logo: 'Logo',
  illustration_flyer: 'Flyer',
  illustration_infographic: 'Infographie',
  'POST /api/opportunities/analyze': "Analyse d'opportunité",
  'POST /api/opportunities/generate-proposals': 'Propositions de business',
}

/** Coût réel des appels d'IA, tel que facturé par OpenRouter. */
export default function AiCosts() {
  const [days, setDays] = useState(30)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    setUsage(null)
    setError(false)
    fetch(`${API_URL}/api/ai/admin/usage?days=${days}`)
      .then((res) => res.json())
      .then((data) => { if (active) { if (data.success) setUsage(data); else setError(true) } })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [days])

  const fcfa = (usd: number, digits = 0) =>
    `${(usd * (usage?.usd_xaf || 0)).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} FCFA`

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-gray-900">Coût réel de l&apos;IA</h2>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Période" className="border border-gray-300 rounded-lg px-3 py-2 text-sm">
          <option value={1}>24 heures</option>
          <option value={7}>7 jours</option>
          <option value={30}>30 jours</option>
        </select>
      </div>
      {error && <p className="text-sm text-red-600">Le relevé des coûts est indisponible.</p>}
      {!error && !usage && <p className="text-sm text-gray-500">Chargement…</p>}
      {usage && usage.calls === 0 && <p className="text-sm text-gray-500">Aucun appel enregistré sur cette période.</p>}
      {usage && usage.calls > 0 && (
        <>
          <p className="text-sm text-gray-600 mb-4">
            <strong className="text-2xl text-gray-900">{fcfa(usage.cost_usd)}</strong>{' '}
            ({usage.cost_usd.toFixed(2)} $) pour {usage.calls.toLocaleString('fr-FR')} appels
            {usage.truncated && ', limité aux 50 000 plus récents'}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="py-2 pr-4 font-medium">Service</th>
                  <th className="py-2 pr-4 font-medium text-right">Appels</th>
                  <th className="py-2 pr-4 font-medium text-right">Échecs</th>
                  <th className="py-2 pr-4 font-medium text-right">Coût moyen</th>
                  <th className="py-2 font-medium text-right">Coût total</th>
                </tr>
              </thead>
              <tbody>
                {usage.services.map((s) => {
                  const priced = s.calls - s.failed - s.unpriced
                  return (
                    <tr key={s.service} className="border-b border-gray-100">
                      <td className="py-2 pr-4 text-gray-900" title={s.models.join(', ')}>{LABELS[s.service] || s.service}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{s.calls.toLocaleString('fr-FR')}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{s.failed}</td>
                      <td className="py-2 pr-4 text-right tabular-nums whitespace-nowrap">{priced > 0 ? fcfa(s.cost_usd / priced, 2) : 'inconnu'}</td>
                      <td className="py-2 text-right tabular-nums whitespace-nowrap">{priced > 0 ? fcfa(s.cost_usd, 1) : 'inconnu'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-500 mt-3">
            Montants renvoyés par OpenRouter, ou calculés au tarif public pour Claude (payé par les crédits de l&apos;abonnement), convertis à {usage.usd_xaf} FCFA pour un dollar. Le sondage du jour et les secours Gemini ou Mistral ne sont pas comptés.
          </p>
        </>
      )}
    </section>
  )
}
