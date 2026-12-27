'use client'

/** Vignette d'un article : image directe, puis par le serveur, sinon une icône. */
import { useState } from 'react'
import { Newspaper } from 'lucide-react'
import { getProxiedImage } from '@/lib/imageProxy'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

export default function ArticleThumb({ url }: { url?: string | null }) {
  const [step, setStep] = useState(0)
  const viaServer = url ? `${API_URL}/api/image-proxy?url=${encodeURIComponent(url)}` : null
  const direct = url ? getProxiedImage(url) : null
  const sources = Array.from(new Set([direct, viaServer].filter(Boolean))) as string[]
  const src = sources[step]
  const next = () => setStep((value) => value + 1)
  return (
    <span className="flex h-20 w-28 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
      {src ? (
        <img key={src} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover"
          onError={next}
          // Le serveur répond par une image d'un pixel quand l'originale n'existe plus
          onLoad={(event) => { if (event.currentTarget.naturalWidth <= 2) next() }} />
      ) : <Newspaper className="h-7 w-7" aria-hidden="true" />}
    </span>
  )
}
