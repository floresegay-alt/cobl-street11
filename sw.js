/* COBL x Street 11 — Service Worker (v1.0.0)
 * Strategy:
 *   - Core HTML/JS/Icon shell: Cache-first with background refresh
 *   - Weekly JSON feeds (league-report, season-stats, schedule, teams, games, players):
 *     Network-first so online users get fresh stats immediately and offline users
 *     still see the last cached report, standings, and schedule.
 */
const CACHE_VERSION = 'cobl-s11-v1.0.101';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const DATA_CACHE = `${CACHE_VERSION}-data`;
const IMG_CACHE = 'cobl-s11-img-v8';

const SHELL_ASSETS = [
  './',
  './app.html',
  './index.html',
  './standings.html',
  './teams.html',
  './players.html',
  './schedule.html',
  './results.html',
  './season.html',
  './gallery.html',
  './boxscore.html',
  './manifest.webmanifest',
  './css/theme.css',
  './js/live-config.js',
  './js/app-shell.js?v=79',
  './js/tracker.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

const DATA_PATHS = [
  'data/league-report.json',
  'season-stats.json',
  'schedule.json',
  'teams.json',
  'data/games.json',
  'data/players.json',
  'data/game-recaps.json',
  'data/photos.json',
  'data/rookies.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(
        SHELL_ASSETS.map((url) =>
          fetch(new Request(url, { cache: 'reload' }))
            .then((res) => (res && res.ok ? cache.put(url, res) : null))
            .catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION) && k !== IMG_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Network-first for app.html and app-shell.js so UI updates show on the very first open (v1.0.57)
  if (req.method === 'GET' && /(\.html|\/js\/app-shell\.js|\/css\/theme\.css)$/.test(new URL(req.url).pathname)) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Stale-while-revalidate for /img/teams/ so replaced team logos auto-update,
  // cache-first for player/shared/overlay/home photos so profiles open instantaneously
  const reqPath = new URL(req.url).pathname;
  if (req.method === 'GET' && /\/img\/teams\//.test(reqPath)) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const net = fetch(req, { cache: 'no-cache' }).then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(() => hit || Response.error());
        return hit || net;
      })
    );
    return;
  }
  if (req.method === 'GET' && /\/img\/(players|shared|overlay|home)\//.test(reqPath)) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        } catch (err) {
          return hit || Response.error();
        }
      })
    );
    return;
  }

  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isDataFeed = DATA_PATHS.some((p) => url.pathname.endsWith('/' + p) || url.pathname.endsWith(p));

  // Network-first (revalidating HTTP cache) for JSON data feeds
  if (isDataFeed) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Network-first (revalidating HTTP cache) for HTML, JS, and CSS so GitHub updates apply immediately
  if (
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css')
  ) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) =>
            cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)
          )
        )
    );
    return;
  }

  // Stale-while-revalidate for icons, images, and fonts
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

// Web Push notification handler (weekly reports & game-day alerts)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'COBL x Street 11 Update',
    body: 'New weekly League Report or game-day update is live!',
    url: './index.html'
  };
  try {
    if (event.data) payload = Object.assign(payload, event.data.json());
  } catch (_) {}

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      data: { url: payload.url || './index.html' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(targetUrl) && 'focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
