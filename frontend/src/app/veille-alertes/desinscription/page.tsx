'use client'

/**
 * Arrêt de l'e-mail du matin, depuis le lien présent dans chaque message.
 * WHY: un clic est demandé, car certaines messageries ouvrent d'elles-mêmes les
 * liens reçus et désinscriraient la personne à son insu.
 */
import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import VeilleShell from '@/components/veille/VeilleShell'
import { veilleApi } from '@/lib/veille'

function Unsubscribe() {
  const id = useSearchParams()?.get('id') || ''
  const [state, setState] = useState<'ask' | 'busy' | 'done'>('ask')
  const [error, setError] = useState('')
  const stop = async () => {
    setState('busy'); setError('')
    try { await veilleApi('/api/veille/recap/unsubscribe', 'POST', { id }); setState('done') } catch (e) { setError((e as Error).message); setState('ask') }
  }
  return (
    <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">{state === 'done' ? 'C’est fait' : 'Ne plus recevoir l’e-mail du matin ?'}</h1>
      {state === 'done'
        ? <p className="mt-3 text-slate-700">Vous ne recevrez plus ce récapitulatif. Les notifications de l’application ne changent pas.</p>
        : <>
            <p className="mt-3 text-slate-700">Le récapitulatif de la veille Gabon Insight ne sera plus envoyé à votre adresse.</p>
            {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
            <button type="button" onClick={stop} disabled={state === 'busy' || !id} className="mt-6 rounded-lg bg-orange-700 px-6 py-3.5 font-semibold text-white hover:bg-orange-800 disabled:opacity-50">Me désinscrire</button>
          </>}
    </div>
  )
}

export default function Page() {
  return <VeilleShell><Suspense fallback={null}><Unsubscribe /></Suspense></VeilleShell>
}
