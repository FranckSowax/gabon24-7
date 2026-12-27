/**
 * Outils de l'application installable (PWA) : détection de l'appareil,
 * installation et abonnement aux notifications push.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

/** Vrai si le site tourne comme une application installée (écran d'accueil). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** iPhone ou iPad (les iPad récents se présentent comme des Mac tactiles). */
export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** Le navigateur sait-il recevoir des notifications push ? */
export function isPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window
}

/** Mémorise qu'un bandeau a été fermé, pour ne pas le remontrer avant `days` jours. */
export function dismissFor(key: string, days: number): void {
  try { localStorage.setItem(key, String(Date.now() + days * 24 * 60 * 60 * 1000)) } catch { /* stockage indisponible */ }
}

export function isDismissed(key: string): boolean {
  try { return Number(localStorage.getItem(key) || 0) > Date.now() } catch { return false }
}

// Le navigateur ne propose l'installation qu'une fois par chargement : l'invite est
// gardée ici pour les bandeaux du site comme pour l'inscription à la veille.
export type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let installPrompt: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

export const getInstallPrompt = () => installPrompt
export function setInstallPrompt(event: InstallPromptEvent | null): void {
  installPrompt = event
  listeners.forEach((listener) => listener())
}
export function onInstallPromptChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

/** Clé publique du serveur, ou null si les notifications n'y sont pas configurées. */
export async function fetchPushPublicKey(): Promise<string | null> {
  try {
    const response = await fetch(`${API_URL}/api/push/config`)
    if (!response.ok) return null
    const data = await response.json()
    return data.enabled && typeof data.publicKey === 'string' ? data.publicKey : null
  } catch {
    return null
  }
}

/**
 * Abonne ce navigateur aux notifications et transmet l'abonnement au serveur.
 * La permission doit déjà être accordée. Renvoie false si quelque chose manque
 * (service worker absent, serveur non configuré, refus du navigateur).
 */
export async function subscribeToPush(publicKey: string): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return false
    const existing = await registration.pushManager.getSubscription()
    const subscription = existing || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    })
    const response = await fetch(`${API_URL}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    })
    return response.ok
  } catch {
    return false
  }
}
