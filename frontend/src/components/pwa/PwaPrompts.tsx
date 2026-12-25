'use client'

/**
 * Bandeaux de l'application installable :
 *  1. « Installer l'application » (Android et ordinateur : installation en un
 *     clic ; iPhone : les deux gestes à faire dans Safari) ;
 *  2. « Activer les notifications » pour être prévenu des nouvelles actualités.
 *
 * WHY: sur iPhone, les notifications ne fonctionnent que dans l'application
 * installée sur l'écran d'accueil. On propose donc toujours l'installation
 * d'abord, puis les notifications. La permission n'est demandée que sur un
 * geste de l'utilisateur (les navigateurs l'exigent).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Bell, Download, Share, PlusSquare, X } from 'lucide-react'
import {
  dismissFor, fetchPushPublicKey, isDismissed, isIos, isPushSupported, isStandalone, subscribeToPush,
} from '@/lib/pwa'
import { GA_ID, useAnalyticsConsent } from '@/lib/analytics-consent'

type Mode = 'install' | 'install-ios' | 'notify' | null
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

const INSTALL_DISMISS_KEY = 'gi_pwa_install_dismissed_until'
const NOTIFY_DISMISS_KEY = 'gi_pwa_notify_dismissed_until'
const SHOW_DELAY_MS = 4000
// Pages où un bandeau gênerait (connexion, paiement, administration).
const HIDDEN_ON = /^\/(auth|admin|paiement|checkout)/

export default function PwaPrompts() {
  const pathname = usePathname() || '/'
  const consent = useAnalyticsConsent()
  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const installEvent = useRef<InstallPromptEvent | null>(null)
  const publicKey = useRef<string | null>(null)

  const decide = useCallback(async () => {
    const standalone = isStandalone()

    if (!standalone && !isDismissed(INSTALL_DISMISS_KEY)) {
      if (installEvent.current) return setMode('install')
      if (isIos()) return setMode('install-ios')
    }

    // Sur iPhone, pas de notifications hors de l'application installée.
    if (!isPushSupported() || (isIos() && !standalone)) return setMode(null)
    if (Notification.permission === 'denied') return setMode(null)

    publicKey.current = publicKey.current || await fetchPushPublicKey()
    if (!publicKey.current) return setMode(null)

    if (Notification.permission === 'granted') {
      // Déjà autorisé : on s'assure en silence que le serveur connaît cet appareil.
      void subscribeToPush(publicKey.current)
      return setMode(null)
    }
    return setMode(isDismissed(NOTIFY_DISMISS_KEY) ? null : 'notify')
  }, [])

  useEffect(() => {
    const onInstallPrompt = (event: Event) => {
      event.preventDefault()
      installEvent.current = event as InstallPromptEvent
      void decide()
    }
    const onInstalled = () => {
      installEvent.current = null
      void decide()
    }
    window.addEventListener('beforeinstallprompt', onInstallPrompt)
    window.addEventListener('appinstalled', onInstalled)
    const timer = window.setTimeout(() => { void decide() }, SHOW_DELAY_MS)
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstallPrompt)
      window.removeEventListener('appinstalled', onInstalled)
      window.clearTimeout(timer)
    }
  }, [decide])

  const install = async () => {
    const event = installEvent.current
    if (!event) return
    setBusy(true)
    try {
      await event.prompt()
      const choice = await event.userChoice
      installEvent.current = null
      if (choice.outcome === 'dismissed') dismissFor(INSTALL_DISMISS_KEY, 14)
    } finally {
      setBusy(false)
      void decide()
    }
  }

  const enableNotifications = async () => {
    setBusy(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission === 'granted' && publicKey.current) {
        const ok = await subscribeToPush(publicKey.current)
        setNotice(ok ? 'Notifications activées.' : 'Activation impossible pour le moment. Réessayez plus tard.')
        if (!ok) dismissFor(NOTIFY_DISMISS_KEY, 1)
      } else if (permission === 'default') {
        dismissFor(NOTIFY_DISMISS_KEY, 7)
      }
    } finally {
      setBusy(false)
      setMode(null)
      window.setTimeout(() => setNotice(null), 5000)
    }
  }

  const close = () => {
    if (mode === 'notify') dismissFor(NOTIFY_DISMISS_KEY, 7)
    else dismissFor(INSTALL_DISMISS_KEY, 14)
    setMode(null)
    // Le bandeau d'installation fermé, on peut encore proposer les notifications.
    if (mode !== 'notify') window.setTimeout(() => { void decide() }, 600)
  }

  if (HIDDEN_ON.test(pathname)) return null
  // Même emplacement que la demande de mesure d'audience : un bandeau à la fois.
  if (GA_ID && consent === 'unset') return null

  if (notice) {
    return (
      <div role="status" className="fixed inset-x-3 bottom-3 z-[9000] mx-auto max-w-md rounded-2xl bg-gray-900 px-4 py-3 text-sm text-white shadow-xl" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>
        {notice}
      </div>
    )
  }
  if (!mode) return null

  const isNotify = mode === 'notify'
  return (
    <aside
      role="dialog"
      aria-label={isNotify ? 'Activer les notifications' : 'Installer l\'application'}
      className="fixed inset-x-3 bottom-3 z-[9000] mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-4 shadow-2xl"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex !flex-nowrap items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={44} height={44} className="h-11 w-11 flex-shrink-0 rounded-xl border border-gray-100" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-gray-900">
            {isNotify ? 'Recevoir les actualités en direct ?' : 'Installer Gabon Insight'}
          </p>
          <p className="mt-0.5 text-xs leading-snug text-gray-600">
            {isNotify
              ? 'Une notification à chaque nouvelle actualité. Vous pourrez les couper à tout moment dans les réglages de votre appareil.'
              : 'L\'actualité du Gabon en un geste depuis votre écran d\'accueil, même avec une connexion faible.'}
          </p>
        </div>
        <button type="button" onClick={close} aria-label="Fermer" className="-mr-1 -mt-1 flex-shrink-0 rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {mode === 'install-ios' ? (
        <ol className="mt-3 space-y-2 rounded-xl bg-gray-50 p-3 text-xs text-gray-700">
          <li className="flex !flex-nowrap items-center gap-2">
            <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-gray-900 text-[10px] font-bold text-white">1</span>
            <span>Touchez <Share className="mx-0.5 inline h-4 w-4 align-text-bottom text-blue-600" aria-label="Partager" /> <strong>Partager</strong> dans la barre de Safari</span>
          </li>
          <li className="flex !flex-nowrap items-center gap-2">
            <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-gray-900 text-[10px] font-bold text-white">2</span>
            <span>Choisissez <PlusSquare className="mx-0.5 inline h-4 w-4 align-text-bottom text-gray-700" aria-hidden="true" /> <strong>Sur l&apos;écran d&apos;accueil</strong></span>
          </li>
          <li className="flex !flex-nowrap items-center gap-2">
            <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-gray-900 text-[10px] font-bold text-white">3</span>
            <span>Ouvrez l&apos;application, puis activez les notifications</span>
          </li>
        </ol>
      ) : (
        <div className="mt-3 flex !flex-nowrap gap-2">
          <button
            type="button"
            onClick={isNotify ? enableNotifications : install}
            disabled={busy}
            className="flex !flex-nowrap flex-1 items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
          >
            {isNotify ? <Bell className="h-4 w-4" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
            {isNotify ? 'Activer' : 'Installer'}
          </button>
          <button type="button" onClick={close} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">
            Plus tard
          </button>
        </div>
      )}
    </aside>
  )
}
