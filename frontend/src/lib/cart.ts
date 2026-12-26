/**
 * Système de gestion du panier publicitaire
 * Stockage localStorage avec fonctions CRUD
 */

import { CAMPAIGN_PRICING, getCampaignPrice } from '@/lib/campaign-pricing'

export interface CartItem {
  id: string
  campaign_type: 'banner-home' | 'banner-feed' | 'video-home' | 'article-trending'
  name: string
  budget: number
  duration_days: number
  start_date: string
  // Détails spécifiques selon type
  details: {
    // Bannières
    banner_title?: string
    banner_description?: string
    desktop_image_url?: string
    mobile_image_url?: string
    banner_image_url?: string
    // Article sponsorisé : adresse publique de l'image de couverture
    article_image_url?: string
    // Vidéo
    video_title?: string
    video_description?: string
    video_url?: string
    // Commun
    redirect_url?: string
    design_request?: boolean
    design_request_notes?: string
  }
  added_at: string
  /**
   * Identifiant de la campagne déjà créée côté serveur pour cet article du
   * panier. Renseigné au paiement : si le paiement échoue puis est relancé, la
   * campagne est réutilisée au lieu d'être créée une seconde fois (un doublon
   * occuperait le créneau et bloquerait la relance).
   */
  campaign_id?: string
}

const CART_STORAGE_KEY = 'gabon-insight-cart'

/**
 * Prix actuel d'un article du panier. Un panier rempli avant un changement de
 * tarif garde l'ancien montant : le serveur refuserait alors le paiement.
 */
function withCurrentPrice(item: CartItem): CartItem {
  if (!CAMPAIGN_PRICING[item.campaign_type]) return item
  const details = item.details as CartItem['details'] & { request_creation?: boolean }
  const creation = details?.design_request === true || details?.request_creation === true
  return { ...item, budget: getCampaignPrice(item.campaign_type, item.duration_days, creation) }
}

/**
 * Récupérer le panier depuis localStorage
 */
export function getCart(): CartItem[] {
  if (typeof window === 'undefined') return []
  
  try {
    const cart = localStorage.getItem(CART_STORAGE_KEY)
    return cart ? (JSON.parse(cart) as CartItem[]).map(withCurrentPrice) : []
  } catch (error) {
    console.error('Erreur lecture panier:', error)
    return []
  }
}

/**
 * Sauvegarder le panier dans localStorage
 */
export function saveCart(cart: CartItem[]): void {
  if (typeof window === 'undefined') return
  
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart))
    // Émettre événement pour mise à jour UI
    window.dispatchEvent(new Event('cart-updated'))
  } catch (error) {
    console.error('Erreur sauvegarde panier:', error)
  }
}

/**
 * Ajouter un item au panier
 */
export function addToCart(item: Omit<CartItem, 'id' | 'added_at'>): CartItem {
  const cart = getCart()
  
  const newItem: CartItem = {
    ...item,
    id: `cart-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    added_at: new Date().toISOString()
  }
  
  cart.push(newItem)
  saveCart(cart)
  
  return newItem
}

/**
 * Retirer un item du panier
 */
export function removeFromCart(itemId: string): void {
  const cart = getCart()
  const filteredCart = cart.filter(item => item.id !== itemId)
  saveCart(filteredCart)
}

/**
 * Mémoriser la campagne créée côté serveur pour un article du panier
 */
export function setCartItemCampaignId(itemId: string, campaignId: string): void {
  saveCart(getCart().map(item => (item.id === itemId ? { ...item, campaign_id: campaignId } : item)))
}

/**
 * Vider le panier
 */
export function clearCart(): void {
  saveCart([])
}

/**
 * Calculer le total du panier
 */
export function getCartTotal(): number {
  const cart = getCart()
  return cart.reduce((total, item) => total + item.budget, 0)
}

/**
 * Nombre d'items dans le panier
 */
export function getCartCount(): number {
  const cart = getCart()
  return cart.length
}

/**
 * Obtenir les infos d'un type de campagne
 */
export function getCampaignTypeInfo(type: string): {
  name: string
  icon: string
  color: string
} {
  const types = {
    'banner-home': {
      name: 'Bannière Page d\'Accueil',
      icon: '🏠',
      color: 'blue'
    },
    'banner-feed': {
      name: 'Bannière Feed Articles',
      icon: '📰',
      color: 'green'
    },
    'video-home': {
      name: 'Vidéo Home',
      icon: '🎬',
      color: 'purple'
    },
    'article-trending': {
      name: 'Article Sponsorisé',
      icon: '🔥',
      color: 'orange'
    }
  }
  
  return types[type as keyof typeof types] || types['banner-home']
}

/**
 * Formater le prix en FCFA
 */
export function formatPrice(amount: number): string {
  return `${amount.toLocaleString('fr-FR')} FCFA`
}

/**
 * Calculer la date de fin d'une campagne
 */
export function calculateEndDate(startDate: string, durationDays: number): string {
  const start = new Date(startDate)
  const end = new Date(start)
  end.setDate(end.getDate() + durationDays)
  return end.toISOString()
}
