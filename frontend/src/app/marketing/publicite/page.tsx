'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Upload, Sparkles, TrendingUp, BarChart3, Eye, Mail, MousePointerClick, Calendar, BadgeCheck } from 'lucide-react'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import { useAuth } from '@/contexts/AuthContext'
import { Loading } from '@/components/ui/Loading'
import axios from '@/lib/axios'
import { CAMPAIGN_PRICING, RESERVATION_PRICING, formatFcfa, getCampaignPrice } from '@/lib/campaign-pricing'

type CampaignType = 'banner-home' | 'banner-feed' | 'video-home' | 'article-trending'

interface Campaign {
  id: string
  campaign_type: CampaignType
  name: string
  status: 'pending' | 'active' | 'rejected' | 'paused' | 'completed'
  views: number | null
  clicks: number | null
  created_at: string
  desktop_image_url?: string | null
  banner_image_url?: string | null
}

const STATUS_LABELS: Record<Campaign['status'], { label: string; className: string }> = {
  active: { label: '✓ Active', className: 'bg-green-100 text-green-700' },
  pending: { label: '⏳ En attente', className: 'bg-yellow-100 text-yellow-700' },
  rejected: { label: '✗ Rejetée', className: 'bg-red-100 text-red-700' },
  paused: { label: 'En pause', className: 'bg-gray-100 text-gray-700' },
  completed: { label: 'Terminée', className: 'bg-gray-100 text-gray-700' },
}

/** Offres sans paiement en ligne : réservation par e-mail. */
const RESERVATION_OFFERS = [
  {
    id: 'recap-opening',
    icon: '▶️',
    title: 'Ouverture de la vidéo du jour',
    description: 'Votre marque ouvre notre vidéo résumé de l\'actualité, avec la mention « Publicité ».',
    features: ['7 éditions, une par jour', 'Sur le site et sur notre page Facebook'],
    price: RESERVATION_PRICING['recap-opening'],
  },
  {
    id: 'pack-discovery',
    icon: '🎁',
    title: 'Pack découverte',
    description: 'La bannière d\'accueil et l\'ouverture de la vidéo du jour, ensemble pendant une semaine.',
    features: ['Bannière d\'accueil pendant 7 jours', '7 ouvertures de la vidéo du jour'],
    price: RESERVATION_PRICING['pack-discovery'],
  },
]

export default function PublicitePage() {
  const router = useRouter()
  const { user, subscriptionPlan, subscriptionLoading, loading: authLoading } = useAuth()
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<CampaignType | null>(null)
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [campaignsError, setCampaignsError] = useState(false)

  // Protection de la page - Attendre que l'abonnement soit chargé
  useEffect(() => {
    if (!authLoading && !subscriptionLoading) {
      if (!user) {
        router.push('/auth/signin?redirect=/marketing/publicite')
      } else if (subscriptionPlan?.slug !== 'pro') {
        router.push('/abonnement')
      }
    }
  }, [user, subscriptionPlan, authLoading, subscriptionLoading, router])

  // Campagnes réelles du compte connecté
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'
    axios
      .get(`${API_URL}/api/campaigns/my-campaigns`)
      .then((response) => {
        if (cancelled) return
        setCampaigns(response.data.campaigns || [])
        setCampaignsError(false)
      })
      .catch((error) => {
        console.error('Erreur chargement des campagnes:', error)
        if (!cancelled) setCampaignsError(true)
      })
    return () => { cancelled = true }
  }, [userId])

  // Afficher loading pendant la vérification
  if (authLoading || subscriptionLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loading />
      </div>
    )
  }

  if (subscriptionPlan?.slug !== 'pro') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loading />
      </div>
    )
  }

  const adTypes = [
    {
      id: 'banner-home' as CampaignType,
      title: 'Bannière d\'accueil',
      description: 'Bannière en haut de la page d\'accueil, au-dessus du fil d\'actualité',
      icon: '🏠',
      color: 'from-orange-500 to-orange-600',
      features: ['Mention « Sponsorisé »', 'Visuels ordinateur et téléphone', 'Vues et clics comptés'],
      price: getCampaignPrice('banner-home', 7)
    },
    {
      id: 'banner-feed' as CampaignType,
      title: 'Bannière dans le fil',
      description: 'Bannière placée entre les articles du fil d\'actualité',
      icon: '📰',
      color: 'from-orange-500 to-orange-600',
      features: ['Mention « Publicité »', 'Visuels ordinateur et téléphone', 'Vues et clics comptés'],
      price: getCampaignPrice('banner-feed', 7)
    },
    {
      id: 'video-home' as CampaignType,
      title: 'Vidéo d\'accueil',
      description: 'Vidéo en plein écran à l\'ouverture de la page d\'accueil, une fois par jour et par visiteur',
      icon: '🎬',
      color: 'from-orange-500 to-orange-600',
      features: ['Mention « Publicité »', 'Lecture automatique, sans le son', 'Format carré, 30 secondes au plus'],
      price: getCampaignPrice('video-home', 7)
    },
    {
      id: 'article-trending' as CampaignType,
      title: 'Article sponsorisé',
      description: 'Article signalé comme sponsorisé, dans le fil et dans les tendances, avec la source « Gabon Insight »',
      icon: '🔥',
      color: 'from-orange-500 to-orange-600',
      features: ['Présence dans le fil et les tendances', 'Page article dédiée', 'Rédaction par vous ou par notre équipe'],
      price: getCampaignPrice('article-trending', 7)
    }
  ]

  const handleCreateCampaign = (type: CampaignType) => {
    // Rediriger vers la page dédiée selon le type
    switch(type) {
      case 'banner-home':
        router.push('/marketing/publicite/banner-home')
        break
      case 'banner-feed':
        router.push('/marketing/publicite/banner-feed')
        break
      case 'video-home':
        router.push('/marketing/publicite/video-home')
        break
      case 'article-trending':
        router.push('/marketing/publicite/article-trending')
        break
    }
  }

  // Prix de la création par l'équipe, à cocher ensuite dans le formulaire
  const creationLabel = (type: CampaignType) => {
    const { creation } = CAMPAIGN_PRICING[type]
    return creation > 0 ? `+${formatFcfa(creation)} HT` : 'incluse dans le prix'
  }

  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Header onMobileMenuToggle={toggleMobileMenu} />
      
      <div className="flex min-h-screen w-full">
        <Sidebar 
          isMobileOpen={isMobileMenuOpen}
          onMobileClose={() => setIsMobileMenuOpen(false)}
        />

        <main className="flex-1 lg:ml-64 p-6 lg:p-8 max-w-7xl mx-auto">
          {/* Header */}
          <div className="mb-8">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 bg-gradient-to-r from-pink-500 to-orange-500 rounded-xl flex items-center justify-center shadow-lg">
                <span className="text-2xl">📢</span>
              </div>
              <div>
                <h1 className="text-3xl font-bold text-gray-900">Publicité</h1>
                <p className="text-gray-600">Créez et gérez vos campagnes publicitaires sur Gabon Insight</p>
              </div>
            </div>

            {/* Introduction */}
            <div className="bg-white border-2 border-transparent bg-clip-padding rounded-xl p-6 mt-6 relative"
              style={{
                borderImage: 'linear-gradient(to right, #f97316, #fb923c, #fdba74) 1'
              }}>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">
                Faites connaître votre marque sur Gabon Insight
              </h2>
              <p className="text-gray-700 leading-relaxed mb-4">
                Choisissez un format et une durée. Notre équipe vérifie chaque campagne avant sa mise en ligne.
                Les prix sont en FCFA, hors taxes, pour une semaine.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                <div className="flex items-center gap-2 text-sm text-gray-700">
                  <BadgeCheck className="w-5 h-5 text-blue-600" />
                  <span>Publicité <strong>toujours signalée</strong></span>
                </div>
                <div className="flex items-center gap-2 text-sm text-gray-700">
                  <Sparkles className="w-5 h-5 text-purple-600" />
                  <span>Création possible par <strong>notre équipe</strong></span>
                </div>
                <div className="flex items-center gap-2 text-sm text-gray-700">
                  <BarChart3 className="w-5 h-5 text-green-600" />
                  <span>Vues et clics <strong>comptés</strong></span>
                </div>
              </div>
            </div>
          </div>

          {/* Types de publicités - Cartes */}
          <div className="mb-12">
            <h2 className="text-2xl font-bold text-gray-900 mb-6">Choisissez votre format publicitaire</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {adTypes.map((type) => (
                <div
                  key={type.id}
                  className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-lg transition-all duration-300 overflow-hidden"
                >
                  {/* Header avec contour orange dégradé */}
                  <div className="bg-white border-2 p-6 relative"
                    style={{
                      borderImage: 'linear-gradient(to right, #f97316, #fb923c, #fdba74) 1',
                      borderBottom: 'none'
                    }}>
                    <div className="flex items-center gap-3 mb-2">
                      <span className="text-4xl">{type.icon}</span>
                      <div>
                        <h3 className="text-xl font-bold text-gray-900">{type.title}</h3>
                        <p className="text-sm text-orange-600 font-semibold">{formatFcfa(type.price)} HT / semaine</p>
                      </div>
                    </div>
                  </div>

                  {/* Contenu */}
                  <div className="p-6">
                    <p className="text-gray-600 mb-4">{type.description}</p>
                    
                    {/* Caractéristiques */}
                    <div className="space-y-2 mb-6">
                      {type.features.map((feature, idx) => (
                        <div key={idx} className="flex items-center gap-2 text-sm text-gray-700">
                          <div className="w-1.5 h-1.5 shrink-0 bg-orange-500 rounded-full"></div>
                          <span>{feature}</span>
                        </div>
                      ))}
                    </div>

                    {/* Boutons d'action */}
                    <div className="space-y-2">
                      <button
                        onClick={() => handleCreateCampaign(type.id)}
                        className="w-full bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-semibold py-3 px-4 rounded-lg transition-all duration-300 flex items-center justify-center gap-2"
                      >
                        <Upload className="w-4 h-4" />
                        Créer ma campagne
                      </button>
                      <p className="text-center text-sm text-gray-600">
                        <Sparkles className="inline w-4 h-4 mr-1 align-text-bottom text-orange-500" />
                        <span>Création par notre équipe : {creationLabel(type.id)}</span>
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Offres sur réservation */}
          <div className="mb-12">
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Sur réservation</h2>
            <p className="text-gray-600 mb-6">Écrivez-nous : nous confirmons les dates avant tout paiement.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {RESERVATION_OFFERS.map((offer) => (
                <div key={offer.id} className="flex flex-col bg-white rounded-xl border border-gray-200 shadow-sm p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <span className="text-4xl">{offer.icon}</span>
                    <div>
                      <h3 className="text-xl font-bold text-gray-900">{offer.title}</h3>
                      <p className="text-sm text-orange-600 font-semibold">{formatFcfa(offer.price)} HT / semaine</p>
                    </div>
                  </div>
                  <p className="text-gray-600 mb-4">{offer.description}</p>
                  <ul className="space-y-2 mb-6">
                    {offer.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2 text-sm text-gray-700">
                        <span className="mt-1.5 w-1.5 h-1.5 shrink-0 bg-orange-500 rounded-full" />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <a
                    href={`mailto:contact@gaboninsight.com?subject=${encodeURIComponent(`Réservation : ${offer.title}`)}`}
                    className="mt-auto w-full border border-orange-500 text-orange-600 hover:bg-orange-50 font-semibold py-3 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <Mail className="w-4 h-4" />
                    Réserver par e-mail
                  </a>
                </div>
              ))}
            </div>
          </div>

          {campaignsError && (
            <p className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              Vos campagnes n&apos;ont pas pu être chargées. Rechargez la page pour réessayer.
            </p>
          )}

          {/* Mes campagnes */}
          {campaigns.length > 0 && (
            <div>
              <h2 className="text-2xl font-bold text-gray-900 mb-6">Mes campagnes</h2>
              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className="text-left px-6 py-4 text-sm font-semibold text-gray-900">Campagne</th>
                        <th className="text-left px-6 py-4 text-sm font-semibold text-gray-900">Statut</th>
                        <th className="text-left px-6 py-4 text-sm font-semibold text-gray-900">Vues</th>
                        <th className="text-left px-6 py-4 text-sm font-semibold text-gray-900">Clics</th>
                        <th className="text-left px-6 py-4 text-sm font-semibold text-gray-900">CTR</th>
                        <th className="text-left px-6 py-4 text-sm font-semibold text-gray-900">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {campaigns.map((campaign) => (
                        <tr key={campaign.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 bg-gray-100 rounded-lg overflow-hidden">
                                {campaign.desktop_image_url || campaign.banner_image_url ? (
                                  <img src={campaign.desktop_image_url || campaign.banner_image_url || ''} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-gray-400">
                                    📢
                                  </div>
                                )}
                              </div>
                              <div>
                                <p className="font-medium text-gray-900">{campaign.name}</p>
                                <p className="text-sm text-gray-500">{adTypes.find(t => t.id === campaign.campaign_type)?.title}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${STATUS_LABELS[campaign.status]?.className || ''}`}>
                              {STATUS_LABELS[campaign.status]?.label || campaign.status}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <Eye className="w-4 h-4 text-gray-400" />
                              <span className="font-semibold text-gray-900">{(campaign.views || 0).toLocaleString('fr-FR')}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <MousePointerClick className="w-4 h-4 text-gray-400" />
                              <span className="font-semibold text-gray-900">{(campaign.clicks || 0).toLocaleString('fr-FR')}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <TrendingUp className="w-4 h-4 text-green-500" />
                              <span className="font-semibold text-green-600">{campaign.views ? `${(((campaign.clicks || 0) / campaign.views) * 100).toFixed(1).replace('.', ',')} %` : '—'}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2 text-sm text-gray-600">
                              <Calendar className="w-4 h-4" />
                              {new Date(campaign.created_at).toLocaleDateString('fr-FR')}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Modal Upload */}
          {showUploadModal && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 overflow-y-auto">
              <div className="bg-white rounded-xl max-w-3xl w-full p-8 my-8">
                <h3 className="text-2xl font-bold mb-4">Créer une campagne</h3>
                <p className="text-gray-600 mb-6">
                  Type: {adTypes.find(t => t.id === selectedType)?.title}
                </p>

                {/* Upload pour bannière page d'accueil (2 images) */}
                {selectedType === 'banner-home' && (
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-3">
                        🖥️ Image Desktop (1200x300px)
                      </label>
                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-blue-500 transition-colors cursor-pointer">
                        <Upload className="w-10 h-10 text-gray-400 mx-auto mb-3" />
                        <p className="text-sm text-gray-600">
                          Cliquez ou glissez votre image ici
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          Format recommandé: 1200x300px (JPG, PNG)
                        </p>
                        <input type="file" className="hidden" accept="image/*" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-3">
                        📱 Image Mobile (800x400px)
                      </label>
                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-blue-500 transition-colors cursor-pointer">
                        <Upload className="w-10 h-10 text-gray-400 mx-auto mb-3" />
                        <p className="text-sm text-gray-600">
                          Cliquez ou glissez votre image ici
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          Format recommandé: 800x400px (JPG, PNG)
                        </p>
                        <input type="file" className="hidden" accept="image/*" />
                      </div>
                    </div>
                  </div>
                )}

                {/* Upload pour autres types (1 image) */}
                {selectedType !== 'banner-home' && (
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-3">
                      {selectedType === 'video-home' ? '🎬 Vidéo' : '🖼️ Image'}
                    </label>
                    <div className="border-2 border-dashed border-gray-300 rounded-lg p-12 text-center hover:border-blue-500 transition-colors cursor-pointer">
                      <Upload className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                      <p className="text-gray-600">
                        Cliquez ou glissez votre {selectedType === 'video-home' ? 'vidéo' : 'image'} ici
                      </p>
                      <p className="text-sm text-gray-400 mt-2">
                        {selectedType === 'video-home' 
                          ? 'MP4, max 30 secondes, 50 MB max' 
                          : selectedType === 'banner-feed'
                          ? 'Format: 800x200px (JPG, PNG)'
                          : 'Format recommandé (JPG, PNG)'}
                      </p>
                      <input 
                        type="file" 
                        className="hidden" 
                        accept={selectedType === 'video-home' ? 'video/*' : 'image/*'} 
                      />
                    </div>
                  </div>
                )}

                {/* Informations complémentaires */}
                <div className="mt-6 space-y-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      Nom de la campagne
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Promotion Nouvel An 2025"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      URL de destination
                    </label>
                    <input
                      type="url"
                      placeholder="https://votresite.com"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      Durée de la campagne
                    </label>
                    <select className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent">
                      <option value="7">1 semaine</option>
                      <option value="14">2 semaines</option>
                      <option value="21">3 semaines</option>
                      <option value="30">1 mois</option>
                    </select>
                  </div>
                </div>

                <div className="flex gap-4 mt-8">
                  <button
                    onClick={() => setShowUploadModal(false)}
                    className="flex-1 px-6 py-3 border border-gray-300 rounded-lg hover:bg-gray-50 font-semibold transition-colors"
                  >
                    Annuler
                  </button>
                  <button
                    className="flex-1 px-6 py-3 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-lg hover:from-orange-600 hover:to-red-600 font-semibold transition-all"
                  >
                    Soumettre pour validation
                  </button>
                </div>

                {/* Info */}
                <div className="mt-6 bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <p className="text-sm text-blue-800">
                    ℹ️ Votre campagne sera examinée par notre équipe sous 24h. Vous recevrez une notification par email.
                  </p>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
