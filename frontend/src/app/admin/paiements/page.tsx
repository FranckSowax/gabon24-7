'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { API_URL } from '@/lib/api-config'

interface Payment {
  reference: string
  customer: string
  amount: number
  status: string
  payment_type: string
  description: string | null
  credits_granted: boolean
  delivery_error: string | null
  created_at: string
}

const STATUS: Record<string, { label: string; style: string }> = {
  pending: { label: 'En attente', style: 'bg-amber-100 text-amber-800' },
  review: { label: 'À vérifier', style: 'bg-red-100 text-red-800' },
  completed: { label: 'Payé', style: 'bg-green-100 text-green-800' },
  failed: { label: 'Échoué', style: 'bg-gray-100 text-gray-700' },
  cancelled: { label: 'Annulé', style: 'bg-gray-100 text-gray-700' },
  expired: { label: 'Expiré', style: 'bg-gray-100 text-gray-700' },
}

/** Paiements encore ouverts, ou encaissés sans être livrés. */
const canCheck = (p: Payment) => ['pending', 'review', 'expired'].includes(p.status) || (p.status === 'completed' && !p.credits_granted)

export default function AdminPaiementsPage() {
  const [payments, setPayments] = useState<Payment[] | null>(null)
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/payments/admin${filter ? `?status=${filter}` : ''}`)
      const data = await res.json()
      if (!data.success) throw new Error()
      setPayments(data.payments)
    } catch {
      setError('La liste des paiements est indisponible.')
    }
  }, [filter])

  useEffect(() => { load() }, [load])

  const check = async (reference: string) => {
    setChecking(reference)
    setNotice('')
    try {
      const res = await fetch(`${API_URL}/api/payments/admin/${encodeURIComponent(reference)}/verifier`, { method: 'POST' })
      const data = await res.json()
      if (!data.success) throw new Error()
      const { status, delivered } = data.payment
      setNotice(`${reference} : ${STATUS[status]?.label || status}${delivered ? ', achat livré' : ', rien à livrer pour le moment'}.`)
      await load()
    } catch {
      setNotice('Vérification impossible pour le moment.')
    } finally {
      setChecking('')
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Paiements</h1>
          <p className="text-sm text-gray-600">Les 100 dernières tentatives d&apos;achat par Airtel Money ou Moov Money.</p>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Statut" className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white text-gray-900">
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      {notice && <p role="status" className="text-sm bg-blue-50 text-blue-800 rounded-lg p-3">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!error && !payments && <p className="text-sm text-gray-500">Chargement…</p>}
      {payments?.length === 0 && <p className="text-sm text-gray-500">Aucun paiement.</p>}

      {payments && payments.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500 border-b">
                {['Date', 'Client', 'Achat', 'Montant', 'Statut', ''].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.reference} className="border-b border-gray-100 align-top text-gray-900">
                  <td className="px-4 py-3 whitespace-nowrap">{new Date(p.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td className="px-4 py-3">{p.customer}</td>
                  <td className="px-4 py-3">
                    {p.description || p.payment_type}
                    <span className="block text-xs text-gray-500 font-mono">{p.reference}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{Number(p.amount).toLocaleString('fr-FR')} FCFA</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${STATUS[p.status]?.style || 'bg-gray-100 text-gray-700'}`}>{STATUS[p.status]?.label || p.status}</span>
                    {p.status === 'completed' && !p.credits_granted && <span className="block text-xs text-red-600 mt-1">Non livré{p.delivery_error ? ` : ${p.delivery_error}` : ''}</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canCheck(p) && (
                      <button onClick={() => check(p.reference)} disabled={checking !== ''} className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">
                        <RefreshCw className={`w-4 h-4 ${checking === p.reference ? 'animate-spin' : ''}`} />
                        Revérifier
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
