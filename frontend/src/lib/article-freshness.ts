/**
 * Fraîcheur des articles de l'accueil : âge affiché et copie gardée par le
 * navigateur. Fonctions pures (l'heure est un paramètre).
 *
 * WHY: l'accueil montrait d'abord la liste de la visite précédente, avec ses
 * « il y a 5 heures » figés au moment de cette visite. Une vieille liste
 * passait pour l'actualité du jour tant que le serveur n'avait pas répondu.
 */

/** En dessous de cet âge, la copie locale est affichée tout de suite. */
export const CACHE_FRESH_MS = 15 * 60 * 1000
/** Délai laissé au serveur avant de montrer quand même une copie plus ancienne. */
export const STALE_FALLBACK_DELAY_MS = 8000

/** « il y a 12 minutes », calculé maintenant ; null si la date est absente ou illisible. */
export function relativeAge(publishedAt: string | null | undefined, now: number = Date.now()): string | null {
  if (!publishedAt) return null
  const time = Date.parse(publishedAt)
  if (Number.isNaN(time)) return null

  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return 'À l\'instant'
  if (minutes < 60) return `il y a ${minutes} minute${minutes > 1 ? 's' : ''}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `il y a ${hours} heure${hours > 1 ? 's' : ''}`
  const days = Math.floor(hours / 24)
  if (days < 7) return `il y a ${days} jour${days > 1 ? 's' : ''}`
  if (days < 30) {
    const weeks = Math.floor(days / 7)
    return `il y a ${weeks} semaine${weeks > 1 ? 's' : ''}`
  }
  if (days < 365) return `il y a ${Math.floor(days / 30)} mois`
  const years = Math.floor(days / 365)
  return `il y a ${years} an${years > 1 ? 's' : ''}`
}

/** Lit la copie locale de l'accueil ; null si elle est absente, vide ou illisible. */
export function parseArticlesCache<T>(raw: string | null, now: number = Date.now()): { articles: T[]; isFresh: boolean } | null {
  if (!raw) return null
  try {
    const { articles, timestamp } = JSON.parse(raw)
    if (!Array.isArray(articles) || articles.length === 0) return null
    const age = now - Number(timestamp)
    return { articles, isFresh: age >= 0 && age < CACHE_FRESH_MS }
  } catch {
    return null
  }
}
