/**
 * Ouvre l'article d'une notification touchée, côté application.
 *
 * Le service worker (public/sw.js) prévient la fenêtre ouverte par un message
 * et met aussi l'adresse de côté : si le téléphone réveille l'application sur
 * son ancienne page, elle retrouve l'article à ouvrir.
 */

const NAV_CACHE = 'gi-nav'
const NAV_KEY = '/__notification-target'
const MAX_AGE_MS = 60 * 1000

/** Adresse à ouvrir, ou null si elle n'est pas de notre site ou déjà affichée. */
export function resolveTarget(url: unknown, current: string): string | null {
  if (typeof url !== 'string') return null
  try {
    const target = new URL(url, current)
    const here = new URL(current)
    if (target.origin !== here.origin) return null
    const path = (u: URL) => u.pathname.replace(/\/$/, '') + u.search
    return path(target) === path(here) ? null : target.href
  } catch {
    return null
  }
}

async function takePending(): Promise<unknown> {
  try {
    if (!(await caches.has(NAV_CACHE))) return null
    const cache = await caches.open(NAV_CACHE)
    const stored = await cache.match(NAV_KEY)
    if (!stored) return null
    await cache.delete(NAV_KEY)
    const { url, at } = await stored.json()
    return Date.now() - at < MAX_AGE_MS ? url : null
  } catch {
    return null
  }
}

/** À appeler une fois par page. Renvoie la fonction de nettoyage. */
export function listenForNotificationOpen(): () => void {
  const open = (url: unknown) => {
    const target = resolveTarget(url, window.location.href)
    if (target) window.location.assign(target)
  }
  const checkPending = () => {
    if (document.visibilityState === 'visible') void takePending().then(open)
  }
  const onMessage = (event: MessageEvent) => {
    if (event.data?.type !== 'gi-open-url') return
    event.ports[0]?.postMessage('ok')
    void takePending().then(() => open(event.data.url))
  }

  navigator.serviceWorker.addEventListener('message', onMessage)
  // Écouteur posé avec addEventListener : la file de messages doit être ouverte.
  navigator.serviceWorker.startMessages()
  document.addEventListener('visibilitychange', checkPending)
  window.addEventListener('focus', checkPending)
  checkPending()
  return () => {
    navigator.serviceWorker.removeEventListener('message', onMessage)
    document.removeEventListener('visibilitychange', checkPending)
    window.removeEventListener('focus', checkPending)
  }
}
