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

const MAX_COMPLETED_TITLE = 240

/**
 * Titre à afficher quand celui du flux est coupé (« a célébré la naissanc... »).
 * Une publication Facebook n'a pas de titre : le flux prend le début du texte et
 * le coupe. On va alors jusqu'à la fin de la phrase, lue dans le texte reçu.
 * Rien n'est inventé : si le texte ne commence pas comme le titre, il reste tel quel.
 * Même règle que `_completeTitle` dans backend/services/push-notifications.js.
 *
 * @example
 *   completeTitle('La paroisse a célébré la naissanc...', 'La paroisse a célébré la naissance du Christ.')
 *   // 'La paroisse a célébré la naissance du Christ'
 */
export function completeTitle(title: string, body: string): string {
  const cut = title.match(/^([\s\S]*\S)\s*(?:…|\.{3})\s*$/)
  if (!cut) return title
  const comparable = (value: string) => value.replace(/\s/g, ' ').replace(/[’‘]/g, "'")
  const start = cut[1].trim().replace(/\s+/g, ' ')
  // Un passage à la ligne termine aussi le titre ; certains flux en font deux espaces.
  const full = htmlToPlainText(body).replace(/\s*\n\s*|\s{2,}/g, '\n')
  if (!comparable(full).startsWith(comparable(start))) return title

  // Trois caractères avant le point : « M. » ou « S.E. » ne terminent pas une phrase.
  const sentenceEnd = /\n|[^\s.]{3}([.!?…]+)(?=\s|$)/g
  sentenceEnd.lastIndex = Math.max(0, start.length - 3)
  let end = full.length
  for (let match = sentenceEnd.exec(full); match; match = sentenceEnd.exec(full)) {
    end = match.index + (match[1] ? match[0].length : 0)
    if (end >= start.length) break
    end = full.length
  }
  const sentence = full.slice(0, end).replace(/\n/g, ' ')
  if (sentence.length <= MAX_COMPLETED_TITLE) return sentence.replace(/([^.])\.$/, '$1')
  const shortened = sentence.slice(0, MAX_COMPLETED_TITLE)
  return `${shortened.slice(0, shortened.lastIndexOf(' '))}…`
}

/**
 * Vrai si deux adresses mènent à la même photo. Facebook sert un même fichier
 * depuis plusieurs serveurs et WordPress en plusieurs tailles : on compare donc
 * le nom du fichier, sans serveur, paramètres ni taille. Un nom trop court
 * (« 1.jpg ») ne prouve rien : l'adresse entière doit alors être identique.
 */
export function isSameImage(a: string | undefined | null, b: string | undefined | null): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const fileName = (url: string) => {
    const file = url.split(/[?#]/)[0].split('/').pop() || ''
    const name = file.match(/^(.+)\.(?:jpe?g|png|gif|webp|avif)$/i)
    return name ? name[1].toLowerCase().replace(/-scaled$/, '').replace(/-\d+x\d+$/, '') : ''
  }
  const name = fileName(a)
  return name.length >= 8 && name === fileName(b)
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
    title: completeTitle(text(row.title), summary || fullText),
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
