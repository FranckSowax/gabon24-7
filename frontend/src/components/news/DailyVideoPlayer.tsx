'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Volume2 } from 'lucide-react'
import { fetchRecapVideo, recapHeadlines, trackRecapView, type RecapVideo } from '@/lib/recap-video'

/**
 * Vidéo du jour en grand, lancée dès l'ouverture de la page.
 *
 * WHY (départ sans le son) : le lecteur arrive ici en touchant une notification.
 * Beaucoup de navigateurs refusent alors une lecture sonore, faute de geste dans
 * la page. On essaie avec le son, sinon la vidéo démarre muette et un bouton
 * permet de l'activer.
 */
export default function DailyVideoPlayer() {
  // undefined : chargement en cours ; null : aucune vidéo récente
  const [video, setVideo] = useState<RecapVideo | null | undefined>(undefined)
  const [needsSound, setNeedsSound] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const viewTracked = useRef(false)

  useEffect(() => {
    let cancelled = false
    fetchRecapVideo().then((result) => { if (!cancelled) setVideo(result) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const element = videoRef.current
    if (!video || !element) return
    element.play().catch((error: DOMException) => {
      // Seul un refus du navigateur justifie de couper le son.
      if (error.name !== 'NotAllowedError') return
      element.muted = true
      setNeedsSound(true)
      // Refusé aussi sans le son (économie d'énergie) : les commandes restent affichées.
      element.play().catch(() => {})
    })
  }, [video])

  const turnSoundOn = () => {
    const element = videoRef.current
    if (!element) return
    element.muted = false
    element.currentTime = 0
    setNeedsSound(false)
    element.play().catch(() => {})
  }

  const trackView = () => {
    if (viewTracked.current || !video) return
    viewTracked.current = true
    trackRecapView(video.id)
  }

  const homeLink = (
    <Link href="/" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-orange-600 hover:text-orange-700">
      Lire l&apos;actualité
      <ArrowRight className="h-4 w-4" />
    </Link>
  )

  if (video === null) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-6 text-center">
        <h1 className="text-lg font-bold text-gray-900">La vidéo n&apos;est pas disponible</h1>
        <p className="mt-2 text-sm text-gray-600">Vérifiez votre connexion ou revenez un peu plus tard.</p>
        {homeLink}
      </div>
    )
  }

  return (
    <article>
      <p className="text-xs font-semibold uppercase tracking-wide text-orange-600">La vidéo du jour</p>
      <h1 className="mb-3 text-lg font-bold leading-snug text-gray-900">{video?.title || 'Le récap de l\'actualité'}</h1>
      <div className="relative mx-auto aspect-[9/16] max-h-[72vh] max-w-full overflow-hidden rounded-xl bg-black">
        {video && (
          <video
            ref={videoRef}
            src={video.video_url}
            playsInline
            controls
            onPlay={trackView}
            onVolumeChange={(event) => { if (!event.currentTarget.muted) setNeedsSound(false) }}
            className="absolute inset-0 h-full w-full object-contain"
          />
        )}
        {needsSound && (
          <button
            type="button"
            onClick={turnSoundOn}
            className="absolute left-1/2 top-4 inline-flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-white/95 px-4 py-2 text-sm font-semibold text-gray-900 shadow-lg"
          >
            <Volume2 className="h-4 w-4 text-orange-600" />
            Activer le son
          </button>
        )}
      </div>
      {video && (
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-snug text-gray-700 marker:text-orange-500">
          {recapHeadlines(video.description, 6).map((headline) => (
            <li key={headline}>{headline}</li>
          ))}
        </ul>
      )}
      {homeLink}
    </article>
  )
}
