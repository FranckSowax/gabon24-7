'use client'

import { GA_ID, setAnalyticsConsent, useAnalyticsConsent } from '@/lib/analytics-consent'

/** Permet de revenir sur son choix depuis la politique de confidentialité. */
export default function AnalyticsChoice() {
  const consent = useAnalyticsConsent()
  if (!GA_ID || consent === 'loading') return null

  const granted = consent === 'granted'
  return (
    <p className="text-gray-700 leading-relaxed mt-3" role="status">
      Mesure d&apos;audience sur cet appareil : <strong>{granted ? 'acceptée' : 'non activée'}</strong>.{' '}
      <button
        type="button"
        onClick={() => setAnalyticsConsent(granted ? 'denied' : 'granted')}
        className="text-orange-600 underline hover:text-orange-700"
      >
        {granted ? 'Retirer mon accord' : 'Accepter la mesure d\'audience'}
      </button>
    </p>
  )
}
