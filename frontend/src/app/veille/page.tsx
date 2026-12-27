'use client'

/** Ma veille : appareil, veilles, articles retenus et e-mail du matin. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import ArticleThumb from '@/components/veille/ArticleThumb'
import AlertEditor from '@/components/veille/AlertEditor'
import DeviceSetup from '@/components/veille/DeviceSetup'
import RecapEmails from '@/components/veille/RecapEmails'
import VeilleShell from '@/components/veille/VeilleShell'
import { useAuth } from '@/contexts/AuthContext'
import { SavedAlert, sectorLabel, useVeilleOptions, VeillePlan, veilleApi, zoneLabel } from '@/lib/veille'

interface Subscription { status: string; current_period_end: string; veille_plans: VeillePlan }
interface Match { match_id: string; alert_name: string; article_id: string; article_title: string; article_image: string | null; matched_keywords: string[]; created_at: string }

const iconButton = 'rounded-lg p-2.5 text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700'
const formatDate = (value: string) => new Date(value).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function VeillePage() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const options = useVeilleOptions()
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [alerts, setAlerts] = useState<SavedAlert[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [filter, setFilter] = useState('')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [closed, setClosed] = useState<{ trialAvailable: boolean } | null>(null)
  const [editing, setEditing] = useState<SavedAlert | 'new' | null>(null)

  const load = useCallback(async () => {
    const [list, found] = await Promise.all([
      veilleApi<{ alerts: SavedAlert[] }>('/api/alerts/user'),
      veilleApi<{ matches: Match[] }>('/api/alerts/recent-matches?limit=60'),
    ])
    setAlerts(list.alerts || []); setMatches(found.matches || [])
  }, [])

  const userId = user?.id
  const start = useCallback(async () => {
    setError('')
    try {
      const state = await veilleApi<{ subscription: Subscription | null; trialAvailable: boolean }>('/api/veille/subscription')
      if (!state.subscription) return setClosed({ trialAvailable: state.trialAvailable })
      setSubscription(state.subscription)
      await load()
      setReady(true)
    } catch (e) { setError((e as Error).message) }
  }, [load])
  useEffect(() => {
    if (loading) return
    if (!userId) router.replace('/auth/signin?redirectTo=/veille')
    else void start()
  }, [loading, userId, router, start])

  const act = async (alert: SavedAlert, method: 'PATCH' | 'DELETE') => {
    if (method === 'DELETE' && !window.confirm(`Supprimer la veille « ${alert.name} » et ses articles ?`)) return
    setError('')
    try { await veilleApi(`/api/alerts/${alert.id}`, method, method === 'PATCH' ? { is_active: !alert.is_active } : undefined); await load() }
    catch (e) { setError((e as Error).message) }
  }

  if (closed) {
    return (
      <VeilleShell>
        <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">Ma veille</h1>
          <p className="mt-3 text-slate-700">{closed.trialAvailable ? 'Vous n’avez pas encore de veille. Choisissez vos articles et essayez 24 heures, sans paiement.' : 'Votre veille est terminée. Choisissez une offre pour recevoir à nouveau vos articles.'}</p>
          <Link href={`/veille-alertes/subscribe${closed.trialAvailable ? '' : '?plan=particulier'}`} className="mt-6 inline-flex rounded-lg bg-orange-700 px-6 py-3.5 font-semibold text-white hover:bg-orange-800">{closed.trialAvailable ? 'Créer ma veille' : 'Voir les offres'}</Link>
        </div>
      </VeilleShell>
    )
  }
  if (!ready || !subscription) {
    return (
      <VeilleShell>
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center">
          {error ? <><p className="text-slate-800">{error}</p><button type="button" onClick={start} className="font-semibold text-orange-800 underline underline-offset-4">Réessayer</button></>
            : <><Loader2 className="h-8 w-8 animate-spin text-orange-700" aria-hidden="true" /><p className="text-slate-700">Chargement de votre veille</p></>}
        </div>
      </VeilleShell>
    )
  }

  const plan = subscription.veille_plans
  const trial = subscription.status === 'trial'
  const included = subscription.status === 'included'
  const canAdd = plan.max_alerts === -1 || alerts.length < plan.max_alerts
  const shown = filter ? matches.filter((match) => match.alert_name === filter) : matches

  return (
    <VeilleShell>
      <div className="mx-auto max-w-4xl space-y-12 px-4 py-8 sm:px-6 sm:py-12">
        <header>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">Ma veille</h1>
          <p className="mt-2 text-slate-700">
            {trial ? 'Essai gratuit' : included ? 'Comprise dans votre abonnement Professionnel' : `Offre ${plan.name}`}, jusqu’au {formatDate(subscription.current_period_end)}.{' '}
            <Link href={included ? '/veille-alertes#tarifs' : `/veille-alertes/subscribe?plan=${trial ? 'particulier' : plan.slug}`} className="font-semibold text-orange-800 underline underline-offset-4">{trial ? 'S’abonner' : included ? 'Suivre plus de sujets' : 'Prolonger'}</Link>
          </p>
        </header>

        <section aria-labelledby="appareil"><h2 id="appareil" className="mb-4 text-xl font-bold text-slate-900">Cet appareil</h2><DeviceSetup signedIn /></section>

        <section aria-labelledby="veilles">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="veilles" className="text-xl font-bold text-slate-900">Ce que vous suivez</h2>
            {canAdd && <button type="button" onClick={() => setEditing('new')} className="inline-flex items-center gap-2 rounded-lg bg-orange-700 px-4 py-2.5 font-semibold text-white hover:bg-orange-800"><Plus className="h-5 w-5" aria-hidden="true" />Ajouter</button>}
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
          <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
            {alerts.map((alert) => (
              <li key={alert.id} className="flex !flex-nowrap items-start justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{alert.name}{!alert.is_active && <span className="ml-2 font-normal text-slate-600">(en pause)</span>}</p>
                  <p className="mt-1 text-sm text-slate-700">{[...alert.categories.map((key) => sectorLabel(options, key)), alert.other_activity, ...alert.keywords].filter(Boolean).join(', ')}</p>
                  {Boolean(alert.agent_terms?.length) && <p className="mt-0.5 text-sm text-slate-600">Recherche élargie à : {alert.agent_terms?.slice(0, 8).join(', ')}{(alert.agent_terms?.length || 0) > 8 && '…'}</p>}
                  <p className="mt-0.5 text-sm text-slate-600">{zoneLabel(options, alert.zone)}, étendue {alert.scope === 'precis' ? 'précise' : 'large'}</p>
                </div>
                <div className="flex flex-shrink-0 !flex-nowrap">
                  <button type="button" className={iconButton} onClick={() => act(alert, 'PATCH')} aria-label={`${alert.is_active ? 'Mettre en pause' : 'Relancer'} ${alert.name}`}>{alert.is_active ? <Pause className="h-5 w-5" aria-hidden="true" /> : <Play className="h-5 w-5" aria-hidden="true" />}</button>
                  <button type="button" className={iconButton} onClick={() => setEditing(alert)} aria-label={`Modifier ${alert.name}`}><Pencil className="h-5 w-5" aria-hidden="true" /></button>
                  <button type="button" className={iconButton} onClick={() => act(alert, 'DELETE')} aria-label={`Supprimer ${alert.name}`}><Trash2 className="h-5 w-5" aria-hidden="true" /></button>
                </div>
              </li>
            ))}
            {alerts.length === 0 && <li className="py-4 text-slate-700">Aucune veille. Ajoutez-en une pour recevoir des articles.</li>}
          </ul>
        </section>

        <section aria-labelledby="articles">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="articles" className="text-xl font-bold text-slate-900">Articles retenus</h2>
            {alerts.length > 1 && (
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrer par veille" className="max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900">
                <option value="">Toutes les veilles</option>{alerts.map((alert) => <option key={alert.id} value={alert.name}>{alert.name}</option>)}
              </select>
            )}
          </div>
          <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
            {shown.map((match) => (
              <li key={match.match_id}>
                <Link href={`/article/${match.article_id}/`} className="group flex !flex-nowrap items-start gap-4 py-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700">
                  <ArticleThumb url={match.article_image} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-3 break-words font-semibold leading-snug text-slate-900 group-hover:underline">{match.article_title}</span>
                    <span className="mt-1 block text-sm text-slate-600">{formatDate(match.created_at)}, pour {match.matched_keywords.slice(0, 3).join(', ')}</span>
                  </span>
                </Link>
              </li>
            ))}
            {shown.length === 0 && <li className="py-4 text-slate-700">Rien pour l’instant. Les articles des dernières 24 heures arrivent quelques minutes après la création d’une veille.</li>}
          </ul>
        </section>

        <RecapEmails />
      </div>
      {editing && <AlertEditor alert={editing === 'new' ? null : editing} max={plan.max_keywords_per_alert} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load().catch((e) => setError(e.message)) }} />}
    </VeilleShell>
  )
}
