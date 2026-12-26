/**
 * Mise en forme des articles : fonctions pures, sans accès réseau ni
 * dépendance au navigateur ou au serveur. Utilisées des deux côtés pour que
 * le HTML rendu par le serveur et celui du navigateur soient identiques.
 *
 * @example
 *   const article = mapArticleRow(row)
 *   const body = htmlToPlainText(article.content)
 */

/** Article tel qu'affiché par la page article (même forme côté serveur et navigateur). */
export interface PublicArticle {
  id: string
  title: string
  summary: string
  content: string
  source: string
  publishedAt: string
  category: string
  viewCount: string
  view_count: number
  url: string
  imageUrl?: string
  author?: string
  trending?: boolean
  /** Contenu payé par un annonceur : la mention « Publicité » est obligatoire. */
  isSponsored?: boolean
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Vrai pour un article sponsorisé (voir backend/services/sponsored-articles.js). */
export function isSponsoredArticle(article: { is_sponsored?: unknown; external_id?: unknown }): boolean {
  return article.is_sponsored === true || text(article.external_id).startsWith('sponsored-')
}

/**
 * Adresse ouverte par une carte : l'article chez l'éditeur ; à défaut, une
 * recherche web de son titre. Un article sponsorisé s'ouvre sur notre page, où
 * il est écrit en entier avec la mention « Publicité ».
 */
export function articleSourceHref(article: {
  id?: string
  title: string
  source?: string
  url?: string | null
  is_sponsored?: boolean
}): string {
  if (article.id && isSponsoredArticle(article)) return `/article/${article.id}`
  if (article.url && /^https?:\/\//i.test(article.url)) return article.url
  return `https://www.google.com/search?q=${encodeURIComponent(`${article.title} ${article.source || ''}`.trim())}`
}

/** Titre et lien à partager : la mention « Publicité » accompagne un article sponsorisé. */
export function articleShareData(
  article: { id: string; title: string; url?: string | null; is_sponsored?: boolean },
  origin: string
): { title: string; url: string } {
  if (!isSponsoredArticle(article)) return { title: article.title, url: article.url || '' }
  return { title: `Publicité : ${article.title}`, url: `${origin}/article/${article.id}` }
}

/** Retire la mention que WordPress ajoute à la fin de ses flux (« L'article … est apparu en premier sur … »). */
export function stripFeedFooter(value: string): string {
  return value
    // Mention complète, ou coupée après « est apparu en premier »
    .replace(/\s*(?:<p>\s*)?(?:L['’]article|The post)\s(?:(?!L['’]article\s|The post\s)[\s\S]){1,600}?(?:est apparu en premier|appeared first)[\s\S]{0,250}$/i, '')
    // Mention coupée avant : elle suit toujours le « […] » de fin d'extrait
    .replace(/(\[(?:…|\.{3}|&#8230;|&hellip;)\])\s*(?:<\/p>\s*<p>\s*)?L['’]article\s[\s\S]{0,400}$/i, '$1')
    .trim()
}

/** Vrai si le résumé n'est que le début du contenu (ou l'inverse) : l'afficher en plus répéterait l'article. */
export function isSummaryRepeated(summary: string, content: string): boolean {
  const normalize = (value: string) =>
    htmlToPlainText(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const a = normalize(summary)
  const b = normalize(content)
  if (!a || !b) return true
  const start = Math.min(a.length, b.length, 80)
  return a.slice(0, start) === b.slice(0, start)
}

/** Convertit une ligne de la table `articles` vers la forme affichée. */
export function mapArticleRow(row: Record<string, unknown>): PublicArticle {
  const summary = stripFeedFooter(text(row.summary) || text(row.summary_ai) || text(row.description))
  const fullText = stripFeedFooter(text(row.content))
  // Certains flux donnent un contenu plus court que le résumé : on garde alors le plus complet.
  const content = isSummaryRepeated(summary, fullText) && summary.length > fullText.length ? summary : fullText
  const imageUrls = Array.isArray(row.image_urls) ? row.image_urls : []
  const viewCount = typeof row.view_count === 'number' ? row.view_count : 0
  return {
    id: String(row.id),
    title: text(row.title),
    summary,
    content: content || summary,
    source: text(row.source),
    publishedAt: text(row.published_at) || text(row.created_at),
    category: text(row.category),
    viewCount: String(viewCount),
    view_count: viewCount,
    url: text(row.url) || text(row.link),
    imageUrl: text(row.image_url) || text(imageUrls[0]) || undefined,
    author: text(row.author) || undefined,
    trending: row.trending === true,
    isSponsored: isSponsoredArticle(row),
  }
}

/**
 * Transforme un contenu d'article (texte, parfois avec des balises HTML) en
 * texte brut. Le résultat est affiché comme du texte par React, qui l'échappe :
 * aucune balise du contenu d'origine n'est interprétée.
 */
export function htmlToPlainText(content: string): string {
  return content
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|blockquote)\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;|&rsquo;/gi, '’')
    .replace(/&hellip;/gi, '…')
    .replace(/&#(\d{2,5});/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
