'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowLeft, CheckCircle, Bookmark, ArrowRight, Sparkles } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { supabase } from '@/lib/supabase'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

function ProposalsContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, loading: authLoading } = useAuth()
  
  const articleId = searchParams?.get('aid')
  const sector = searchParams?.get('sector')
  
  const [proposals, setProposals] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [savedProjects, setSavedProjects] = useState<Set<number>>(new Set())
  const [savingProjects, setSavingProjects] = useState<Set<number>>(new Set())
  const [savedProjectIds, setSavedProjectIds] = useState<Map<number, string>>(new Map())
  const [selectedBudget, setSelectedBudget] = useState<string>('')
  const [userContext, setUserContext] = useState<any>(null)
  const [originalArticle, setOriginalArticle] = useState<any>(null)

  useEffect(() => {
    // Attendre la fin de la vérification de session avant toute redirection
    if (authLoading) return

    if (!articleId || !sector || !user) {
      router.push('/business/analyzer')
      return
    }

    // Charger les propositions depuis le localStorage (temporaire)
    // En production, elles seraient chargées depuis l'API
    const storedProposals = localStorage.getItem('mobile_proposals')
    if (storedProposals) {
      setProposals(JSON.parse(storedProposals))
    }
    
    // Charger le budget sélectionné et le contexte utilisateur
    const storedBudget = localStorage.getItem('mobile_selected_budget')
    if (storedBudget) {
      setSelectedBudget(storedBudget)
    }
    
    const storedContext = localStorage.getItem('mobile_user_context')
    if (storedContext) {
      setUserContext(JSON.parse(storedContext))
    }
    
    // Charger l'article original
    const storedArticle = localStorage.getItem('mobile_article')
    if (storedArticle) {
      setOriginalArticle(JSON.parse(storedArticle))
    }
    
    setIsLoading(false)
  }, [articleId, sector, user, router, authLoading])

  const saveProject = async (index: number) => {
    if (!user || savedProjects.has(index)) return

    setSavingProjects(prev => new Set(prev).add(index))

    try {
      // Récupérer le token d'authentification
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        throw new Error('Token d\'authentification manquant')
      }

      const proposal = proposals[index]
      const analysis = JSON.parse(localStorage.getItem('mobile_analysis') || '{}')

      // Construire l'objet article depuis localStorage ou données disponibles
      const article = {
        id: articleId,
        title: originalArticle?.title || proposal.titre,
        summary: originalArticle?.summary || proposal.description,
        url: originalArticle?.url || '',
        source: originalArticle?.source || '',
        published_at: new Date().toISOString()
      }

      const response = await fetch(`${API_URL}/api/saved-projects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          userId: user.id,
          article: article,
          analysis: analysis,
          secteurSelectionne: sector,
          budgetSelectionne: selectedBudget || userContext?.budget_principal || 'Non spécifié',
          proposition: proposal,
          userContext: userContext || {}
        })
      })

      if (!response.ok) {
        const errorText = await response.text()
        console.error('❌ Erreur API:', response.status, errorText)
        throw new Error('Erreur lors de la sauvegarde')
      }

      const data = await response.json()
      
      if (data.success) {
        const projectId = data.projectId
        
        setSavedProjects(prev => new Set(prev).add(index))
        
        // Sauvegarder l'ID du projet
        if (projectId) {
          setSavedProjectIds(prev => new Map(prev).set(index, projectId))
        }
        
        // Notification succès
        alert('✅ Projet sauvegardé avec succès !')
      } else {
        throw new Error(data.error || 'Erreur lors de la sauvegarde')
      }
    } catch (error) {
      console.error('❌ Erreur sauvegarde:', error)
      const errorMessage = error instanceof Error ? error.message : 'Erreur inconnue'
      alert(`❌ Erreur lors de la sauvegarde du projet\n\n${errorMessage}`)
    } finally {
      setSavingProjects(prev => {
        const newSet = new Set(prev)
        newSet.delete(index)
        return newSet
      })
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-orange-500 mx-auto mb-4"></div>
          <p className="text-gray-900">Chargement des propositions...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-white/90 backdrop-blur-lg border-b border-gray-200">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <button
            onClick={() => router.back()}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-6 h-6 text-gray-900" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Propositions</h1>
            <p className="text-sm text-gray-500">{decodeURIComponent(sector || '')}</p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 py-6">
        {proposals.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-2xl border border-gray-200 p-8 text-center"
          >
            <Sparkles className="w-16 h-16 text-orange-700 mx-auto mb-4" />
            <h2 className="text-gray-900 font-semibold text-xl mb-2">Aucune proposition disponible</h2>
            <p className="text-gray-600 mb-6">
              Retournez à la personnalisation pour générer des propositions adaptées
            </p>
            <button
              onClick={() => router.back()}
              className="px-6 py-3 bg-gradient-to-r from-yellow-400 to-orange-500 text-black font-semibold rounded-xl"
            >
              Retour
            </button>
          </motion.div>
        ) : (
          <div className="space-y-4">
            {proposals.map((proposal, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1 }}
                className="bg-white rounded-xl border border-gray-200 p-4"
              >
                {/* Header */}
                <div className="flex items-start justify-between mb-3">
                  <h3 className="font-semibold text-gray-900 flex-1">{proposal.titre}</h3>
                  <div className="ml-3 px-3 py-1 bg-orange-50 rounded-full border border-orange-200">
                    <span className="text-orange-700 font-bold text-sm">
                      {proposal.score_faisabilite}%
                    </span>
                  </div>
                </div>
                
                {/* Description */}
                <p className="text-gray-600 text-sm mb-4 line-clamp-3">
                  {proposal.description}
                </p>
                
                {/* Investissements & Délai */}
                <div className="mb-4 space-y-3">
                  {proposal.premiers_investissements && (
                    <div>
                      <p className="text-gray-500 text-xs mb-2">Premiers investissements :</p>
                      {(() => {
                        const val: any = proposal.premiers_investissements

                        // Fonction pour nettoyer le texte (supprimer prix, parenthèses, etc.)
                        const cleanText = (text: string): string => {
                          return text
                            // Supprimer les montants avec devise
                            .replace(/\d{1,3}(?:[,.\s]\d{3})*\s*(?:XAF|FCFA|F\s*CFA|€|\$|EUR|USD)/gi, '')
                            // Supprimer les nombres seuls entre parenthèses (500), (1 500), etc.
                            .replace(/\(\s*\d[\d\s,.]*\s*\)/g, '')
                            // Supprimer les parenthèses vides ou avec juste des espaces
                            .replace(/\(\s*\)/g, '')
                            // Supprimer les nombres isolés de plus de 3 chiffres (probablement des prix)
                            .replace(/\b\d{4,}\b/g, '')
                            // Nettoyer les espaces multiples
                            .replace(/\s+/g, ' ')
                            // Supprimer les points finaux multiples ou isolés
                            .replace(/\.{2,}/g, '.')
                            .replace(/^\s*[.,;:]\s*/g, '')
                            .replace(/\s*[.,;:]\s*$/g, '')
                            .trim()
                        }

                        // Convertir en tableau propre
                        let items: string[] = []
                        if (Array.isArray(val)) {
                          items = val.map(cleanText).filter(s => s.length > 2)
                        } else {
                          // Parser une chaîne en liste
                          items = String(val || '')
                            .split(/(?:\s*[•–—]\s+|\s+-\s+|[;]|\n)+/)
                            .map(cleanText)
                            .filter(s => s.length > 2)
                        }

                        // Filtrer les éléments trop courts ou invalides
                        items = items.filter(item =>
                          item.length > 3 &&
                          !/^[\d\s.,]+$/.test(item) && // Pas que des chiffres
                          !/^\)$/.test(item) // Pas juste une parenthèse
                        )

                        if (items.length > 0) {
                          return (
                            <ul className="space-y-2 pl-2">
                              {items.slice(0, 6).map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <span className="text-orange-700 mt-1 flex-shrink-0">•</span>
                                  <span className="text-gray-900 text-sm leading-relaxed">{item}</span>
                                </li>
                              ))}
                            </ul>
                          )
                        }
                        return null
                      })()}
                    </div>
                  )}
                  {proposal.delai_lancement && (
                    <div>
                      <p className="text-gray-500 text-xs mb-1">Délai de lancement</p>
                      <p className="text-gray-900 font-medium text-sm">{proposal.delai_lancement}</p>
                    </div>
                  )}
                </div>
                
                {/* Avantages */}
                {proposal.avantages && proposal.avantages.length > 0 && (
                  <div className="mb-4">
                    <p className="text-gray-500 text-xs mb-2">Avantages :</p>
                    <div className="space-y-1">
                      {proposal.avantages.slice(0, 2).map((avantage: string, i: number) => (
                        <div key={i} className="flex items-center gap-2">
                          <CheckCircle className="w-4 h-4 text-green-600 flex-shrink-0" />
                          <p className="text-gray-600 text-sm">{avantage}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <button 
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      saveProject(index)
                    }}
                    disabled={savingProjects.has(index)}
                    className={`flex-1 py-3 sm:py-2 px-4 rounded-lg font-medium transition-all flex items-center justify-center gap-2 touch-manipulation ${
                      savedProjects.has(index)
                        ? 'bg-green-600 text-white'
                        : 'bg-gray-100 text-gray-900 hover:bg-gray-200 active:bg-gray-300'
                    }`}
                  >
                    {savingProjects.has(index) ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-900"></div>
                        Sauvegarde...
                      </>
                    ) : savedProjects.has(index) ? (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        Sauvegardé
                      </>
                    ) : (
                      <>
                        <Bookmark className="w-4 h-4" />
                        Sauvegarder
                      </>
                    )}
                  </button>
                  <button 
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      const projectId = savedProjectIds.get(index)
                      if (!projectId) {
                        alert('⚠️ Veuillez d\'abord sauvegarder ce projet pour accéder aux options avancées')
                        return
                      }
                      router.push(`/business/mes-projets?projectId=${projectId}&openCard=true`)
                    }}
                    disabled={!savedProjects.has(index)}
                    className={`flex-1 py-3 sm:py-2 bg-gradient-to-r from-yellow-400 to-orange-500 text-black font-semibold rounded-lg hover:from-yellow-500 hover:to-orange-600 active:from-yellow-600 active:to-orange-700 transition-all flex items-center justify-center gap-2 touch-manipulation ${
                      !savedProjects.has(index) ? 'opacity-50 cursor-not-allowed bg-gray-600' : ''
                    }`}
                  >
                    Aller + Loin
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function ProposalsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-orange-500 mx-auto mb-4"></div>
          <p className="text-gray-900">Chargement...</p>
        </div>
      </div>
    }>
      <ProposalsContent />
    </Suspense>
  )
}
