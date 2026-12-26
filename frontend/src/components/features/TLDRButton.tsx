'use client'

import React, { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ExternalLink } from 'lucide-react'
import SponsoredLabel from '@/components/ui/SponsoredLabel'
import { groupTldrPoints, keepNumbersTogether, readingSeconds } from '@/lib/tldr'

interface TLDRButtonProps {
  articleTitle: string
  articleUrl?: string
  source?: string
  category?: string
  /** Ancienneté déjà mise en forme (« 2h », « 3 jours »). */
  publishedLabel?: string
  /** Résumé en une phrase, affiché en tête quand les points ont des rubriques. */
  summaryAi?: string | null
  /** Points pré-générés depuis Supabase. */
  tldrPoints?: string[] | null
  isSponsored?: boolean
}

// Icône personnalisée pour le résumé (3 lignes avec points)
const SummaryIcon = ({ className }: { className?: string }) => (
  <svg 
    className={className} 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="currentColor" 
    strokeWidth="2" 
    strokeLinecap="round" 
    strokeLinejoin="round"
  >
    {/* 3 lignes avec puces */}
    <circle cx="4" cy="6" r="1.5" fill="currentColor" />
    <line x1="8" y1="6" x2="20" y2="6" />
    <circle cx="4" cy="12" r="1.5" fill="currentColor" />
    <line x1="8" y1="12" x2="20" y2="12" />
    <circle cx="4" cy="18" r="1.5" fill="currentColor" />
    <line x1="8" y1="18" x2="20" y2="18" />
  </svg>
)

export function TLDRButton({
  articleTitle,
  articleUrl,
  source,
  category,
  publishedLabel,
  summaryAi,
  tldrPoints,
  isSponsored = false,
}: TLDRButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!isOpen) return
    const trigger = triggerRef.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown)
      trigger?.focus()
    }
  }, [isOpen])

  // Ne pas afficher le bouton si pas de TL;DR pré-généré
  if (!tldrPoints || tldrPoints.length < 3) {
    return null
  }

  const sections = groupTldrPoints(tldrPoints)
  const isStructured = sections.some((section) => section.label)
  // Les anciens points répètent la phrase de résumé : on ne l'affiche qu'avec les rubriques.
  const lead = isStructured ? summaryAi : null
  const seconds = readingSeconds([lead || '', ...tldrPoints])
  const details = [source, publishedLabel].filter(Boolean).join(' • ')

  const close = () => setIsOpen(false)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setIsOpen(true)
        }}
        className="flex items-center justify-center gap-1 px-2 py-1 text-xs font-medium text-orange-600 bg-orange-50 hover:bg-orange-100 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
        title="Lire le résumé"
        aria-label="Lire le résumé"
      >
        <SummaryIcon className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Résumé</span>
      </button>

      {/* WHY: portail vers body, sinon la carte et les boutons flottants passent devant. */}
      {isOpen && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 sm:p-4"
          onClick={(event) => {
            event.stopPropagation()
            close()
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="flex w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            style={{ maxHeight: '90dvh', flexWrap: 'nowrap' }}
            onClick={(event) => event.stopPropagation()}
          >
            {/* WHY: grilles plutôt que flex, car globals.css force le retour à la ligne des .flex sur téléphone. */}
            <div className="grid flex-shrink-0 grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-gray-200 px-5 py-3">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-orange-500 to-red-600 text-white" style={{ width: '2.25rem' }}>
                <SummaryIcon className="h-5 w-5" />
              </span>
              <div>
                <p className="font-bold leading-tight text-gray-900">Résumé Express</p>
                <p className="text-xs text-gray-500">Lecture : {seconds} secondes</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label="Fermer le résumé"
                className="grid h-11 w-11 place-items-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                style={{ width: '2.75rem' }}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
              {isSponsored && <p className="mb-2"><SponsoredLabel /></p>}
              {category && (
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-orange-600">{category}</p>
              )}
              <h3 id={titleId} className="break-words text-lg font-bold leading-snug text-gray-900">{articleTitle}</h3>
              {details && <p className="mt-1 text-sm text-gray-500">{details}</p>}

              {lead && (
                <p className="mt-4 rounded-lg bg-orange-50 p-3 text-base font-medium leading-relaxed text-gray-900">{keepNumbersTogether(lead)}</p>
              )}

              {isStructured ? (
                <dl className="mt-2 divide-y divide-gray-100">
                  {sections.map((section, index) => (
                    <div key={index} className="py-3">
                      {section.label && (
                        <dt className="mb-1 text-sm font-semibold text-orange-600">{section.label}</dt>
                      )}
                      {section.sentences.map((sentence, position) => (
                        <dd key={position} className="mb-1.5 text-[15px] leading-relaxed text-gray-700 last:mb-0">{sentence}</dd>
                      ))}
                    </div>
                  ))}
                </dl>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100">
                  {sections.map((section, index) => (
                    <li key={index} className="grid grid-cols-[auto_1fr] gap-3 py-3 text-[15px] leading-relaxed text-gray-700">
                      <span className="mt-2 h-2 w-2 rounded-full bg-orange-500" aria-hidden="true" />
                      <span>{section.sentences[0]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div
              className="flex-shrink-0 border-t border-gray-200 px-5 pt-3"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              {articleUrl && (
                <a
                  href={articleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full rounded-xl bg-gradient-to-r from-orange-500 to-red-500 px-4 py-3 text-center font-semibold text-white transition-colors hover:from-orange-600 hover:to-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
                >
                  {source && !isSponsored ? `Lire l'article sur ${source}` : "Lire l'article complet"}
                  <ExternalLink className="ml-2 inline h-4 w-4 align-[-2px]" aria-hidden="true" />
                </a>
              )}
              <p className="mt-2 text-center text-xs text-gray-500">
                Résumé rédigé par une IA. L'article du média fait foi.
              </p>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
