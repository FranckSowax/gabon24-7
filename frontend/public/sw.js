/* Service worker Gabon Insight — hors-ligne « faible connexion ».
 * Sans dépendance (pas de chaîne de build) :
 *  - assets immuables (_next/static, covers, icons)  → Cache First
 *  - API formations (cours, progression, streak)     → Network First (repli cache)
 *  - navigations (pages)                             → Network First (repli cache, puis /offline/)
 * Incrémenter VERSION pour invalider les anciens caches.
 *
 * Gère aussi les notifications push (nouvelles actualités) : affichage et clic.
 */
const VERSION = 'gi-v2';
const STATIC_CACHE = `${VERSION}-static`;
const API_CACHE = `${VERSION}-api`;
const PAGE_CACHE = `${VERSION}-pages`;
const OFFLINE_URL = '/offline/';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PAGE_CACHE).then((c) => c.addAll([OFFLINE_URL]).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(url) {
  return url.origin === self.location.origin && (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/covers/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/favicon.ico'
  );
}

// GET d'API formations utiles hors-ligne (cours, progression, streak, classement)
function isFormationsApi(url) {
  return /\/api\/formations\/(courses|progress$|streak|leaderboard)/.test(url.pathname);
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res && res.ok) (await caches.open(cacheName)).put(request, res.clone());
  return res;
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const fb = await caches.match(fallbackUrl);
      if (fb) return fb;
    }
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (isFormationsApi(url)) {
    event.respondWith(networkFirst(request, API_CACHE));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, PAGE_CACHE, OFFLINE_URL));
  }
});

// ---------- Notifications push ----------
// Le serveur envoie { title, body, url, icon, image, tag }. Tout est facultatif
// sauf le titre : un message illisible affiche quand même une notification
// (obligatoire sur iPhone, où une notification push muette fait perdre l'abonnement).
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Gabon Insight';
  const options = {
    body: typeof data.body === 'string' ? data.body : 'Nouvelle actualité',
    icon: data.icon || '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || undefined,
    data: { url: typeof data.url === 'string' ? data.url : '/' },
  };
  if (typeof data.image === 'string' && data.image.startsWith('https://')) options.image = data.image;
  event.waitUntil(self.registration.showNotification(title, options));
});

// Clic : ouvre l'article dans l'application (fenêtre existante si possible).
// Seules les adresses de notre site sont ouvertes.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target;
  try {
    target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
    if (target.origin !== self.location.origin) target = new URL('/', self.location.origin);
  } catch (e) {
    target = new URL('/', self.location.origin);
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) { try { await client.navigate(target.href); } catch (e) { /* onglet non contrôlé */ } }
        return;
      }
    }
    await self.clients.openWindow(target.href);
  })());
});
