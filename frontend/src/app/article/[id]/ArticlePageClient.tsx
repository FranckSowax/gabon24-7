'use client'

import { useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, Share2, Bookmark, Clock, Eye, Calendar } from 'lucide-react'
import DOMPurify from 'dompurify'
import { supabase } from '@/lib/supabase'
import SponsoredLabel from '@/components/ui/SponsoredLabel'
import ScrollToTop from '@/components/ui/ScrollToTop'
import { articleTrackingService } from '@/lib/article-tracking'
import { htmlToPlainText, isSameImage, isSummaryRepeated, mapArticleRow, type PublicArticle } from '@/lib/article-format'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

type Article = PublicArticle

/**
 * Nettoie le contenu et en retire la photo déjà affichée en couverture : la
 * plupart des flux la remettent au début du texte. Les autres photos restent.
 */
function buildRichHtml(content: string, coverUrl?: string): string {
  const body = DOMPurify.sanitize(content.replace(/\n/g, '<br>'), { RETURN_DOM: true }) as HTMLElement
  body.querySelectorAll('img').forEach((image) => {
    if (!isSameImage(image.getAttribute('src'), coverUrl)) return
    // Retire aussi le lien ou le cadre qui ne contenait que cette photo
    let node: Element = image
    while (node.parentElement && node.parentElement !== body
      && node.parentElement.children.length === 1 && !node.parentElement.textContent?.trim()) {
      node = node.parentElement
    }
    while (node.nextSibling && (node.nextSibling.nodeName === 'BR'
      || (node.nextSibling.nodeType === Node.TEXT_NODE && !node.nextSibling.textContent?.trim()))) {
      node.nextSibling.remove()
    }
    node.remove()
  })
  return body.innerHTML
}

/**
 * Affichage d'un article. `initialArticle` est fourni par le serveur : le
 * texte est alors présent dès le HTML livré. Sans lui (base injoignable au
 * rendu), le navigateur charge l'article comme avant.
 */
export function ArticlePageClient({ initialArticle = null }: { initialArticle?: PublicArticle | null }) {
  const params = useParams()
  const router = useRouter()
  const [article, setArticle] = useState<Article | null>(initialArticle)
  const [loading, setLoading] = useState(!initialArticle)
  // Version mise en forme du contenu, calculée dans le navigateur uniquement
  const [richHtml, setRichHtml] = useState<string | null>(null)
  // Couverture introuvable : la photo du texte est alors gardée
  const [coverFailed, setCoverFailed] = useState(false)
  const coverRef = useRef<HTMLImageElement>(null)
  const viewCounted = useRef(false)
  const historyRecorded = useRef<string | null>(null)
  const [isFavorite, setIsFavorite] = useState(false)
  const [user, setUser] = useState<any>(null)

  useEffect(() => {
    const getUser = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      setUser(user)
    }
    getUser()
  }, [])

  // Chargement par le navigateur uniquement si le serveur n'a pas fourni l'article
  useEffect(() => {
    if (initialArticle || !params?.id) return
    let cancelled = false

    const fetchArticle = async () => {
      try {
        const { data, error } = await supabase
          .from('articles')
          .select('*')
          .eq('id', params.id)
          .single()

        if (error) {
          console.error('Erreur récupération article:', error)
          return
        }
        if (data && !cancelled) setArticle(mapArticleRow(data))
      } catch (error) {
        console.error('Erreur:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchArticle()
    return () => { cancelled = true }
  }, [initialArticle, params?.id])

  // Vue comptée une seule fois par affichage, par le serveur. Avant, le
  // navigateur écrivait lui-même le compteur dans la base, et deux fois par
  // visite pour un lecteur connecté.
  useEffect(() => {
    if (!article?.id || viewCounted.current) return
    viewCounted.current = true

    fetch(`${API_URL}/api/articles/${article.id}/view`, { method: 'POST' })
      .then((response) => {
        if (!response.ok) return
        setArticle(prev => prev
          ? { ...prev, view_count: prev.view_count + 1, viewCount: String(prev.view_count + 1) }
          : prev)
      })
      .catch(() => {})
  }, [article?.id])

  // Historique de lecture du lecteur connecté (une fois par article)
  useEffect(() => {
    if (!user || !article || historyRecorded.current === article.id) return
    historyRecorded.current = article.id

    articleTrackingService.recordReadingHistory({
      userId: user.id,
      articleId: article.id,
      articleTitle: article.title,
      articleContent: article.content,
      articleSummary: article.summary,
      articleUrl: article.url,
      articleSource: article.source,
      articleCategory: article.category, // ✅ Catégorie IA
      articlePublishedAt: article.publishedAt,
      readingDuration: 0, // Sera mis à jour au départ
      deviceType: 'web'
    }).catch(() => {})
  }, [user, article])

  // Le serveur rend le contenu en texte brut (aucune balise interprétée). Si
  // le contenu d'origine contient du HTML, le navigateur le remplace après
  // coup par une version nettoyée, comme avant.
  useEffect(() => {
    const content = article?.content || ''
    if (/<[a-z][\s\S]*>/i.test(content)) {
      setRichHtml(buildRichHtml(content, coverFailed ? undefined : article?.imageUrl))
    } else {
      setRichHtml(null)
    }
  }, [article?.content, article?.imageUrl, coverFailed])

  // La couverture peut échouer avant que React n'écoute `onError`
  useEffect(() => {
    const cover = coverRef.current
    if (cover?.complete && cover.naturalWidth === 0) setCoverFailed(true)
  }, [article?.imageUrl])

  // Ouvert depuis une notification, l'article est la première page : il n'y a
  // rien derrière et « retour » ne faisait rien. On va alors à l'accueil.
  const goBack = () => {
    if (window.history.length > 1) router.back()
    else router.push('/')
  }

  const handleShare = () => {
    if (!article) return
    
    const text = `${article.isSponsored ? 'Publicité\n' : ''}${article.title}\n\n${article.summary}\n\nSource: ${article.source}\nVia Gabon Insight`
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`
    window.open(whatsappUrl, '_blank')
  }

  const toggleFavorite = async () => {
    if (!user || !article) return

    try {
      if (isFavorite) {
        await supabase
          .from('user_favorites')
          .delete()
          .eq('user_id', user.id)
          .eq('article_id', article.id)
        setIsFavorite(false)
      } else {
        await supabase
          .from('user_favorites')
          .insert({
            user_id: user.id,
            article_id: article.id,
            article_title: article.title,
            article_url: article.url
          })
        setIsFavorite(true)
      }
    } catch (error) {
      console.error('Erreur favoris:', error)
    }
  }

  const formatDate = (dateStr: string) => {
    try {
      const date = new Date(dateStr)
      return date.toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        // Fuseau fixé : le serveur et le navigateur affichent la même heure
        timeZone: 'Africa/Libreville'
      })
    } catch {
      return 'Date inconnue'
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500"></div>
      </div>
    )
  }

  if (!article) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Article non trouvé</h1>
          <button
            onClick={() => router.push('/')}
            className="bg-orange-500 text-white px-6 py-2 rounded-lg hover:bg-orange-600 transition-colors"
          >
            Retour à l'accueil
          </button>
        </div>
      </div>
    )
  }

  // Les données structurées (JSON-LD) sont émises par le serveur, dans page.tsx.
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header mobile/desktop */}
      <div className="bg-white shadow-sm sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-3 sm:px-4 lg:px-6 py-3 flex items-center justify-between">
          <button
            onClick={goBack}
            aria-label="Retour"
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-6 h-6 text-gray-600" />
          </button>
          
          <div className="flex items-center space-x-2">
            <button
              onClick={handleShare}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <Share2 className="w-5 h-5 text-gray-600" />
            </button>
            
            {user && (
              <button
                onClick={toggleFavorite}
                className={`p-2 hover:bg-gray-100 rounded-lg transition-colors ${
                  isFavorite ? 'text-orange-500' : 'text-gray-600'
                }`}
              >
                <Bookmark className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Contenu principal */}
      <div className="max-w-4xl mx-auto px-3 sm:px-4 lg:px-6 py-4 sm:py-6 lg:py-8">
        <article className="bg-white rounded-xl shadow-sm overflow-hidden">
          {/* Contenu payé : signalé avant l'image et le titre */}
          {article.isSponsored && (
            <div role="note" className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-3 text-sm text-gray-800">
              <SponsoredLabel className="mr-2" />
              {article.source ? `Article proposé par ${article.source}` : 'Article proposé par un annonceur'}
            </div>
          )}

          {/* Image de l'article */}
          {(() => {
            const shouldProxyImage = (url?: string) => {
              if (!url) return false
              if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return false
              try {
                const u = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://gabon-insight.netlify.app')
                const isSameOrigin = typeof window !== 'undefined' && u.hostname === window.location.hostname
                return !isSameOrigin
              } catch {
                return false
              }
            }
            const raw = article.imageUrl
            const proxied = raw && shouldProxyImage(raw)
              ? `${API_URL}/api/image-proxy?url=${encodeURIComponent(raw)}&title=${encodeURIComponent(article.title || '')}`
              : raw
            return proxied && !coverFailed ? (
              <div className="aspect-video w-full overflow-hidden">
                <img
                  ref={coverRef}
                  src={proxied}
                  alt={article.title}
                  className="w-full h-full object-cover"
                  onError={() => setCoverFailed(true)}
                  referrerPolicy="no-referrer"
                />
              </div>
            ) : null
          })()}

          <div className="p-4 sm:p-6 lg:p-8">
            {/* Métadonnées */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-xs sm:text-sm text-gray-500 mb-4">
              <div className="flex items-center space-x-1">
                <span className="font-medium text-orange-600">{article.source}</span>
              </div>
              
              <div className="flex items-center space-x-1">
                <Calendar className="w-4 h-4" />
                <span>{formatDate(article.publishedAt)}</span>
              </div>
              
              <div className="flex items-center space-x-1">
                <Eye className="w-4 h-4" />
                <span>{`${Number(article.view_count ?? article.viewCount ?? 0)} ${Number(article.view_count ?? article.viewCount ?? 0) > 1 ? 'vues' : 'vue'}`}</span>
              </div>

              {article.author && (
                <div className="flex items-center space-x-1">
                  <span>Par {article.author}</span>
                </div>
              )}
            </div>

            {/* Titre */}
            <h1 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900 mb-4 leading-tight">
              {article.title}
            </h1>

            {/* Résumé, seulement s'il apporte autre chose que le début de l'article */}
            {!isSummaryRepeated(article.summary, article.content) && (
              <div className="bg-orange-50 border-l-4 border-orange-500 p-3 sm:p-4 mb-4 sm:mb-6">
                <p className="text-gray-700 font-medium">{article.summary}</p>
              </div>
            )}

            {/* Contenu */}
            <div className="prose prose-sm sm:prose-base lg:prose-lg max-w-none">
              {richHtml ? (
                <div
                  className="text-gray-800 leading-relaxed whitespace-pre-wrap"
                  dangerouslySetInnerHTML={{ __html: richHtml }}
                />
              ) : (
                <div className="text-gray-800 leading-relaxed whitespace-pre-wrap">
                  {htmlToPlainText(article.content)}
                </div>
              )}
            </div>

            {/* Actions en bas */}
            <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t border-gray-200">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-4">
                  <button
                    onClick={handleShare}
                    className="flex items-center justify-center space-x-2 bg-green-500 text-white px-4 py-2.5 sm:py-2 rounded-lg hover:bg-green-600 transition-colors text-sm sm:text-base"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Partager sur WhatsApp</span>
                  </button>
                  
                  {article.url && (
                    <a
                      href={article.url}
                      target="_blank"
                      rel={article.isSponsored ? 'sponsored noopener noreferrer' : 'noopener noreferrer'}
                      className="flex items-center justify-center space-x-2 bg-orange-600 font-semibold text-white px-4 py-2.5 sm:py-2 rounded-lg hover:bg-orange-700 transition-colors text-sm sm:text-base"
                    >
                      <span className="hidden sm:inline">{article.isSponsored ? "Site de l'annonceur" : "Lire l'article entier"}</span>
                      <span className="sm:hidden">{article.isSponsored ? 'Annonceur' : "Lire l'article entier"}</span>
                    </a>
                  )}
                </div>

                {user && (
                  <button
                    onClick={toggleFavorite}
                    className={`flex items-center justify-center space-x-2 px-4 py-2.5 sm:py-2 rounded-lg transition-colors text-sm sm:text-base ${
                      isFavorite 
                        ? 'bg-orange-100 text-orange-600 hover:bg-orange-200' 
                        : 'border border-gray-300 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
                    <span className="hidden sm:inline">{isFavorite ? 'Retiré des favoris' : 'Ajouter aux favoris'}</span>
                    <span className="sm:hidden">{isFavorite ? 'Retiré' : 'Favoris'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </article>
      </div>
      {/* Bouton remonter en haut (desktop + mobile) */}
      <ScrollToTop />
    </div>
  )
}
