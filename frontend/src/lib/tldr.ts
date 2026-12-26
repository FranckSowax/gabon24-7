/**
 * Points du « Résumé Express » : fonctions pures.
 *
 * Un point récent s'écrit « Rubrique : phrase » ; les anciens sont de simples
 * phrases. Mêmes rubriques que TLDR_LABELS dans
 * backend/services/article-ai-enrichment.js.
 */

const LABELS = ['Les faits', 'Les acteurs', 'Les chiffres', 'Le contexte', 'La suite']
const LABELLED_POINT = new RegExp(`^(${LABELS.join('|')})\\s*:\\s*(\\S[\\s\\S]*)$`, 'i')

export interface TldrSection {
  /** Rubrique, ou null pour les points des anciens résumés. */
  label: string | null
  sentences: string[]
}

/** Empêche un nombre (« 11 000 ») d'être coupé en fin de ligne. */
export function keepNumbersTogether(value: string): string {
  return value.replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')
}

/**
 * Regroupe les points par rubrique, dans l'ordre reçu.
 *
 * @example
 *   groupTldrPoints(['Les faits : A.', 'Les faits : B.', 'La suite : C.'])
 *   // [{ label: 'Les faits', sentences: ['A.', 'B.'] }, { label: 'La suite', sentences: ['C.'] }]
 */
export function groupTldrPoints(points: string[]): TldrSection[] {
  const sections: TldrSection[] = []
  for (const point of points) {
    const text = keepNumbersTogether(point.trim())
    const match = text.match(LABELLED_POINT)
    const label = match ? LABELS.find((name) => name.toLowerCase() === match[1].toLowerCase()) ?? null : null
    const sentence = match ? match[2].charAt(0).toUpperCase() + match[2].slice(1) : text
    const existing = label ? sections.find((section) => section.label === label) : undefined
    if (existing) existing.sentences.push(sentence)
    else sections.push({ label, sentences: [sentence] })
  }
  return sections
}

/** Temps de lecture en secondes, arrondi à 5 (environ 200 mots par minute). */
export function readingSeconds(texts: string[]): number {
  const words = texts.join(' ').split(/\s+/).filter(Boolean).length
  return Math.max(10, Math.round((words / 200) * 12) * 5)
}
