'use client'

/**
 * Installation de l'application, puis autorisation des notifications.
 *
 * WHY: sur iPhone, les notifications n'existent que dans l'application installée,
 * et celle-ci ne partage pas la connexion de Safari : il faut s'y reconnecter.
 */
import { useCallback, useEffect, useState } from 'react'
import { Bell, Check, Download, PlusSquare, Share } from 'lucide-react'
import { fetchPushPublicKey, getInstallPrompt, isIos, isPushSupported, isStandalone, onInstallPromptChange, setInstallPrompt, subscribeToPush } from '@/lib/pwa'
import { veilleApi } from '@/lib/veille'

type Push = 'checking' | 'off' | 'on' | 'denied' | 'needs-install' | 'unsupported' | 'failed'
interface Props { /** Client connecté : l'appareil est rattaché à son compte */ signedIn: boolean; onReady?: () => void }

const button = 'inline-flex items-center justify-center gap-2 rounded-lg bg-orange-700 px-5 py-3 font-semibold text-white hover:bg-orange-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2'

function Row({ done, icon: Icon, title, children }: { done: boolean; icon: typeof Bell; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex !flex-nowrap items-start gap-4 p-5">
      <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${done ? 'bg-green-700 text-white' : 'bg-slate-100 text-slate-800'}`}>
        {done ? <Check className="h-5 w-5" aria-hidden="true" /> : <Icon className="h-5 w-5" aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1"><p className="pt-2 font-semibold text-slate-900">{title}</p>{children}</div>
    </li>
  )
}

export default function DeviceSetup({ signedIn, onReady }: Props) {
  const [ready, setReady] = useState(false)
  const [installed, setInstalled] = useState(false)
  const [canPrompt, setCanPrompt] = useState(false)
  const [ios, setIos] = useState(false)
  const [mobile, setMobile] = useState(false)
  const [push, setPush] = useState<Push>('checking')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState('')

  const link = useCallback(async () => {
    const key = await fetchPushPublicKey()
    const ok = Boolean(key) && await subscribeToPush(key as string)
    setPush(ok ? 'on' : 'failed')
    if (ok) onReady?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const standalone = isStandalone()
    setInstalled(standalone); setIos(isIos()); setMobile(/android|iphone|ipad|mobile/i.test(navigator.userAgent) || isIos())
    setCanPrompt(Boolean(getInstallPrompt())); setReady(true)
    const onInstalled = () => setInstalled(true)
    window.addEventListener('appinstalled', onInstalled)
    const stop = onInstallPromptChange(() => setCanPrompt(Boolean(getInstallPrompt())))
    if (isIos() && !standalone) setPush('needs-install')
    else if (!isPushSupported()) setPush('unsupported')
    else if (Notification.permission === 'denied') setPush('denied')
    else if (Notification.permission === 'granted') void link()
    else setPush('off')
    return () => { window.removeEventListener('appinstalled', onInstalled); stop() }
    // signedIn : après connexion, l'appareil déjà autorisé est rattaché au compte
  }, [link, signedIn])

  const install = async () => {
    const event = getInstallPrompt()
    if (!event) return
    await event.prompt()
    const { outcome } = await event.userChoice
    setInstallPrompt(null)
    if (outcome === 'accepted') setInstalled(true)
  }
  const enable = async () => {
    setBusy(true)
    const permission = await Notification.requestPermission()
    if (permission === 'granted') await link()
    else setPush(permission === 'denied' ? 'denied' : 'off')
    setBusy(false)
  }
  const sendTest = async () => {
    setBusy(true); setTest('')
    try { await veilleApi('/api/veille/test-notification', 'POST', {}); setTest('Notification envoyée. Elle doit s’afficher dans quelques secondes.') }
    catch (e) { setTest((e as Error).message) }
    setBusy(false)
  }

  if (!ready) return <div className="h-44 rounded-xl border border-slate-200 bg-slate-50" />
  return (
    <ol className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      <Row done={installed} icon={Download} title={installed ? 'Application installée' : 'Installez l’application'}>
        {installed ? null : canPrompt ? (
          <><p className="mt-1 text-sm text-slate-700">Gratuite et légère, elle s’ajoute à votre écran d’accueil.</p><button type="button" onClick={install} className={`${button} mt-3`}>Installer</button></>
        ) : ios ? (
          <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>Dans Safari, touchez <Share className="inline h-4 w-4 align-text-bottom text-blue-700" aria-hidden="true" /> <strong>Partager</strong>.</li>
            <li>Choisissez <PlusSquare className="inline h-4 w-4 align-text-bottom" aria-hidden="true" /> <strong>Sur l’écran d’accueil</strong>.</li>
            <li>Ouvrez l’application, connectez-vous, puis revenez dans <strong>Veille &amp; Alertes</strong>.</li>
          </ol>
        ) : mobile ? (
          <p className="mt-1 text-sm text-slate-700">Ouvrez le menu de votre navigateur (⋮), puis touchez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.</p>
        ) : (
          <p className="mt-1 text-sm text-slate-700">Pour être prévenu partout, ouvrez <strong>gaboninsight.com</strong> sur votre téléphone et connectez-vous avec le même compte.</p>
        )}
      </Row>
      <Row done={push === 'on'} icon={Bell} title={push === 'on' ? 'Notifications activées sur cet appareil' : 'Autorisez les notifications'}>
        {push === 'off' && <><p className="mt-1 text-sm text-slate-700">Vous êtes prévenu dès qu’un article vous concerne.</p><button type="button" disabled={busy} onClick={enable} className={`${button} mt-3`}>Autoriser</button></>}
        {push === 'needs-install' && <p className="mt-1 text-sm text-slate-700">Cette étape se fait dans l’application, une fois installée.</p>}
        {push === 'denied' && <p className="mt-1 text-sm text-slate-700">Elles sont bloquées. Autorisez-les pour gaboninsight.com dans les réglages de votre navigateur ou de votre téléphone, puis rouvrez cette page.</p>}
        {push === 'unsupported' && <p className="mt-1 text-sm text-slate-700">Ce navigateur ne les accepte pas. Utilisez Chrome sur Android, ou l’application installée sur iPhone.</p>}
        {push === 'failed' && <><p className="mt-1 text-sm text-slate-700">L’activation n’a pas abouti. Réessayez dans un instant.</p><button type="button" disabled={busy} onClick={() => { setPush('checking'); void link() }} className={`${button} mt-3`}>Réessayer</button></>}
        {push === 'on' && signedIn && <button type="button" disabled={busy} onClick={sendTest} className="mt-1 text-sm font-semibold text-orange-800 underline underline-offset-4 disabled:opacity-60">Envoyer une notification de test</button>}
        <p aria-live="polite" className="mt-1 text-sm text-slate-700 empty:hidden">{test}</p>
      </Row>
    </ol>
  )
}
