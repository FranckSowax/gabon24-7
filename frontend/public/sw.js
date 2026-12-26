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
// Page à ouvrir après un clic sur une notification (lue par src/lib/notification-open.ts).
const NAV_CACHE = 'gi-nav';
const NAV_KEY = '/__notification-target';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PAGE_CACHE).then((c) => c.addAll([OFFLINE_URL]).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION) && k !== NAV_CACHE).map((k) => caches.delete(k))))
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
  // 200 seulement : une réponse partielle (206, vidéos) ne peut pas être mise en cache.
  if (res && res.status === 200) {
    const copy = res.clone();
    caches.open(cacheName).then((c) => c.put(request, copy)).catch(() => { /* stockage plein */ });
  }
  return res;
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone()).catch(() => { /* stockage plein ou réponse partielle */ });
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
  // Les vidéos sont demandées par morceaux : le navigateur les gère lui-même.
  if (request.headers.has('range')) return;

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
// Le serveur envoie { title, body, url, icon, image, tag }, plus un bloc
// `web_push` / `notification` que les iPhone récents (iOS 18.4 et plus) traitent
// eux-mêmes, clic compris. Tout est facultatif sauf le titre : un message
// illisible affiche quand même une notification (obligatoire sur iPhone, où une
// notification push muette fait perdre l'abonnement).
self.addEventListener('push', (event) => {
  // Notification déjà préparée par le système : la remplacer ferait repasser le
  // clic par `notificationclick`, peu fiable sur iPhone.
  if (event.notification) return;
  let data = {};
  try { data = (event.data && event.data.json()) || {}; } catch (e) { data = {}; }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Gabon Insight';
  const options = {
    body: typeof data.body === 'string' ? data.body : 'Nouvelle actualité',
    icon: data.icon || '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || undefined,
    data: { url: typeof data.url === 'string' ? data.url : '/' },
  };
  // Grande image : Android et ordinateur. L'iPhone l'ignore.
  if (typeof data.image === 'string' && data.image.startsWith('https://')) options.image = data.image;
  event.waitUntil(self.registration.showNotification(title, options));
});

// Demande à une fenêtre de l'application d'ouvrir l'adresse ; vrai si elle répond.
function askWindow(client, url) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 700);
    channel.port1.onmessage = () => { clearTimeout(timer); resolve(true); };
    client.postMessage({ type: 'gi-open-url', url }, [channel.port2]);
  });
}

// Clic : ouvre l'article dans l'application (fenêtre existante si possible).
// Seules les adresses de notre site sont ouvertes.
// WHY: sur iPhone, `client.navigate` échoue souvent et `openWindow` peut ouvrir
// l'accueil au lieu de l'article : le clic semblait sans effet. L'adresse est
// donc aussi mise de côté, et l'application l'ouvre elle-même à son réveil.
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
    try {
      const cache = await caches.open(NAV_CACHE);
      await cache.put(NAV_KEY, new Response(JSON.stringify({ url: target.href, at: Date.now() })));
    } catch (e) { /* stockage plein : les autres moyens suffisent souvent */ }

    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find((w) => w.focused) || windows[0];
    if (client) {
      try { await client.focus(); } catch (e) { /* déjà au premier plan, ou refusé */ }
      if (await askWindow(client, target.href)) return;
      try { if (await client.navigate(target.href)) return; } catch (e) { /* fenêtre non contrôlée */ }
    }
    await self.clients.openWindow(target.href);
  })());
});
