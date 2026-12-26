'use client'

/**
 * Google Analytics, chargé uniquement si NEXT_PUBLIC_GA_ID est défini ET si le
 * visiteur a accepté la mesure d'audience.
 *
 * Les pages vues sont envoyées ici, avec une adresse nettoyée. Dans Google
 * Analytics, l'option « Changements de page basés sur l'historique du
 * navigateur » (mesures améliorées) doit donc rester décochée, sinon chaque
 * page est comptée deux fois.
 */

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import {
  GA_ID, getAnalyticsConsent, isPrivatePath, publicPageUrl, setAnalyticsConsent, useAnalyticsConsent,
} from '@/lib/analytics-consent'

type GtagWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void }

function loadGoogleAnalytics(): void {
  const w = window as GtagWindow
  if (w.gtag) return

  // Interrupteur officiel de Google, relu à chaque envoi : coupe la mesure dès
  // que le visiteur retire son accord ou entre sur une page privée.
  Object.defineProperty(window, `ga-disable-${GA_ID}`, {
    configurable: true,
    get: () => getAnalyticsConsent() !== 'granted' || isPrivatePath(window.location.pathname),
  })

  w.dataLayer = w.dataLayer || []
  // gtag.js exige l'objet `arguments`, pas un tableau.
  w.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments)
  }
  w.gtag('js', new Date())
  w.gtag('config', GA_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  })

  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`
  document.head.appendChild(script)
}

export default function Analytics() {
  const pathname = usePathname() || '/'
  const consent = useAnalyticsConsent()
  const lastPage = useRef<string | null>(null)
  const measured = consent === 'granted' && !isPrivatePath(pathname)

  useEffect(() => {
    if (!GA_ID || !measured) return
    // Court délai : le titre de la nouvelle page est posé juste après la navigation.
    const timer = window.setTimeout(() => {
      const page = publicPageUrl(window.location.href)
      if (page === lastPage.current) return
      const cameFromOutside = document.referrer && !document.referrer.startsWith(window.location.origin)
      const referrer = lastPage.current || (cameFromOutside ? document.referrer : '')
      lastPage.current = page

      loadGoogleAnalytics()
      const { gtag } = window as GtagWindow
      gtag?.('set', { page_location: page, page_referrer: referrer })
      gtag?.('event', 'page_view', { page_title: document.title })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [pathname, measured])

  if (!GA_ID || consent !== 'unset' || isPrivatePath(pathname)) return null

  return (
    <aside
      role="dialog"
      aria-label="Mesure d'audience"
      className="fixed inset-x-3 bottom-3 z-[9000] mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-4 shadow-2xl"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <p className="text-sm font-bold text-gray-900">Nous aider à améliorer le site ?</p>
      <p className="mt-0.5 text-xs leading-snug text-gray-600">
        Avec votre accord, Google Analytics compte les visites et les pages lues. Aucune publicité.{' '}
        <Link href="/politique-de-confidentialite" className="text-orange-700 underline">En savoir plus</Link>
      </p>
      <div className="mt-3 flex !flex-nowrap gap-2">
        {(['denied', 'granted'] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            onClick={() => setAnalyticsConsent(choice)}
            className="flex-1 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
          >
            {choice === 'granted' ? 'Accepter' : 'Refuser'}
          </button>
        ))}
      </div>
    </aside>
  )
}
