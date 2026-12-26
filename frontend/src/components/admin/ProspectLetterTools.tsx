'use client'

import { useMemo, useState } from 'react'
import { Eye, EyeOff, Printer } from 'lucide-react'
import { LOGO_PATH } from '@/lib/prospect-email'
import { isLetterReady, printLetters, renderLettersHtml } from '@/lib/prospect-letter'

const BUTTON = 'inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50'

/** Aperçu A4 et impression du courrier de la fiche. N'envoie rien. */
export default function ProspectLetterTools({ company, recipient, source, subject, text }: {
  company: string
  recipient: string
  source: string
  subject: string
  text: string
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const letter = useMemo(() => ({ recipient, subject, text }), [recipient, subject, text])
  const ready = isLetterReady(letter)
  const title = `Courrier ${company}`
  const html = useMemo(
    () => (open && ready ? renderLettersHtml([letter], { logo: window.location.origin + LOGO_PATH, title }) : ''),
    [open, ready, letter, title]
  )

  const print = () => {
    setError(null)
    try {
      printLetters([letter], { logo: window.location.origin + LOGO_PATH, title })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/50 p-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={print} disabled={!ready} className={BUTTON}>
          <Printer className="h-4 w-4" /> Imprimer le courrier
        </button>
        <button type="button" onClick={() => setOpen(!open)} disabled={!ready} aria-expanded={open} className={BUTTON}>
          {open ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {open ? 'Masquer l’aperçu' : 'Voir le courrier'}
        </button>
      </div>
      {!ready && <p className="text-sm text-gray-600">Il faut un destinataire, un objet et un texte.</p>}
      {ready && !source.trim() && (
        <p className="text-sm font-medium text-amber-800">Adresse postale à compléter ou à vérifier : aucune source n’est notée.</p>
      )}
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
      {open && ready && (
        <iframe title={`Courrier pour ${company}`} srcDoc={html} sandbox="" className="h-[36rem] w-full rounded-lg border bg-white" />
      )}
      <p className="text-sm text-gray-600">La lettre tient sur une page A4, datée du jour. Signez à la main avant l’envoi.</p>
    </div>
  )
}
