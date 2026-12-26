'use client'

import { useEffect, useMemo, useState } from 'react'
import { Copy, Download, Eye, EyeOff } from 'lucide-react'
import { buildEml, cleanVideoUrl, DEFAULT_VIDEO_URL, LOGO_PATH, renderEmailHtml, renderEmailText, VIDEO_IMAGE_PATH } from '@/lib/prospect-email'

const VIDEO_KEY = 'gabon-insight-email-video'
const BUTTON = 'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50'

async function imageBase64(path: string): Promise<string> {
  const response = await fetch(path)
  if (!response.ok) throw new Error('Une image de l’e-mail n’a pas pu être chargée.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary)
}

const fileName = (company: string) => `email-${company.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'prospect'}.eml`

/** Aperçu de l'e-mail mis en forme, copie et brouillon .eml. N'envoie rien. */
export default function ProspectEmailTools({ company, to, subject, text, canWrite }: {
  company: string
  to: string | null
  subject: string
  text: string
  canWrite: boolean
}) {
  const [open, setOpen] = useState(false)
  const [video, setVideo] = useState(DEFAULT_VIDEO_URL)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    try { setVideo(localStorage.getItem(VIDEO_KEY) || DEFAULT_VIDEO_URL) } catch { /* stockage bloqué : la vidéo par défaut reste */ }
  }, [])

  const changeVideo = (value: string) => {
    setVideo(value)
    try { localStorage.setItem(VIDEO_KEY, value) } catch { /* même cas */ }
  }

  const ready = !!text.trim() && !!subject.trim()
  const videoInvalid = !!video.trim() && !cleanVideoUrl(video)
  const email = useMemo(() => ({ subject, text, videoUrl: video }), [subject, text, video])
  const html = useMemo(() => {
    if (!open || !ready) return ''
    const origin = window.location.origin
    return renderEmailHtml(email, { logo: origin + LOGO_PATH, video: origin + VIDEO_IMAGE_PATH })
  }, [open, ready, email])

  const copy = async () => {
    try {
      const origin = window.location.origin
      const content = renderEmailHtml(email, { logo: origin + LOGO_PATH, video: origin + VIDEO_IMAGE_PATH })
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([content], { type: 'text/html' }),
        'text/plain': new Blob([renderEmailText(email)], { type: 'text/plain' }),
      })])
      setMessage({ text: 'E-mail copié avec sa mise en forme : collez-le dans un nouveau message.' })
    } catch {
      setMessage({ text: 'La copie est bloquée par le navigateur : téléchargez plutôt le brouillon.', error: true })
    }
  }

  const download = async () => {
    try {
      if (!to) throw new Error('Il manque l’adresse du destinataire.')
      const [logo, videoImage] = await Promise.all([imageBase64(LOGO_PATH), imageBase64(VIDEO_IMAGE_PATH)])
      const url = URL.createObjectURL(new Blob([buildEml({ ...email, to }, { logo, video: videoImage })], { type: 'message/rfc822' }))
      const link = document.createElement('a')
      link.href = url
      link.download = fileName(company)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage({ text: 'Brouillon téléchargé. Il n’est pas envoyé.' })
    } catch (error) {
      setMessage({ text: (error as Error).message, error: true })
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/50 p-4">
      <p className="text-sm font-semibold text-gray-900">E-mail mis en forme</p>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-gray-700">Lien de la vidéo, le même pour toutes les fiches</span>
        <input
          value={video} onChange={(e) => changeVideo(e.target.value)} type="url" placeholder="https://…"
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
        <span className={`mt-1 block text-sm ${videoInvalid ? 'text-red-700' : 'text-gray-600'}`}>
          {videoInvalid ? 'Ce lien n’est ni sur YouTube ni dans le stockage du site : la vidéo ne sera pas dans l’e-mail.'
            : video.trim() ? 'L’image cliquable de la vidéo est dans l’e-mail.' : 'Sans lien, l’e-mail part sans l’image de la vidéo.'}
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen(!open)} disabled={!ready} aria-expanded={open} className={`${BUTTON} bg-white`}>
          {open ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {open ? 'Masquer l’aperçu' : 'Voir l’aperçu'}
        </button>
        <button type="button" onClick={copy} disabled={!ready || !canWrite} className={`${BUTTON} bg-white`}>
          <Copy className="h-4 w-4" /> Copier l’e-mail
        </button>
        <button type="button" onClick={download} disabled={!ready || !canWrite} className={`${BUTTON} bg-white`}>
          <Download className="h-4 w-4" /> Télécharger le brouillon
        </button>
      </div>
      {message && <p role={message.error ? 'alert' : 'status'} className={`text-sm font-medium ${message.error ? 'text-red-700' : 'text-green-800'}`}>{message.text}</p>}
      {open && ready && (
        <iframe title={`Aperçu de l’e-mail pour ${company}`} srcDoc={html} sandbox="" className="h-[32rem] w-full rounded-lg border bg-white" />
      )}
    </div>
  )
}
