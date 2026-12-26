import { useEffect, useState } from 'react'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

export type ServicePrices = Record<string, number>
let pending: Promise<ServicePrices> | null = null

/** Tarifs facturés par le serveur (clé du service → crédits). Chargés une fois par visite. */
export function loadServicePrices(): Promise<ServicePrices> {
  if (!pending) {
    pending = fetch(`${API_URL}/api/pricing`)
      .then((res) => res.json())
      .then((data) => {
        const prices: ServicePrices = {}
        for (const items of Object.values(data?.pricing || {}) as { key: string; credits: number }[][]) {
          for (const item of items) prices[item.key] = item.credits
        }
        return prices
      })
      .catch(() => { pending = null; return {} })
  }
  return pending
}

/** Vide tant que les tarifs ne sont pas chargés : prévoir une valeur de secours. */
export function useServicePrices(): ServicePrices {
  const [prices, setPrices] = useState<ServicePrices>({})
  useEffect(() => {
    let active = true
    loadServicePrices().then((p) => { if (active) setPrices(p) })
    return () => { active = false }
  }, [])
  return prices
}
