const CACHE_NAME = 'gym-v0.8.126';

const ASSET_URLS = [
  'index.html',
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'db.js',
  'components.js',
  'setup.js',
  'programme-text.js',
  'exercise-names.js',
  'session.js',
  'analytics.js',
  'chart-kit.js',
  'compare.js',
  'appearance.js',
  'stats.js',
  'sound.js',
  'effort.js',
  'checkins.js',
  'social.js',
  'sync.js',
  'sync-rules.js',
  'sync-view.js',
  'sync-invite.js',
  'social-rules.js',
  'social-ui.js',
  'pages.js',
  'wake-lock.js',
  'settings.js',
  'body.js',
  'body-map.js',
  'invite-view.js',
  'share.js',
  'music.js',
  'events.js',
  'leaderboard.js',
  'https://cdn.jsdelivr.net/npm/vue@3.4.21/dist/vue.global.prod.js',
  'https://cdn.jsdelivr.net/npm/dexie@3.2.4/dist/dexie.min.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.2/dist/chart.umd.min.js',
  'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap',
];

self.addEventListener('install', event => {
  // cache: 'reload' bypasses the HTTP cache so a new version never stores stale files
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return Promise.allSettled(ASSET_URLS.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  // The API is live data behind a sign-in: never cache it, let the network answer
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || (url.origin === location.origin && url.pathname.startsWith('/api/'))) return;
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (response && response.status === 200 && response.type !== 'opaque') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      }).catch(() => new Response('Not found', { status: 404, statusText: 'Not Found' }));
    })
  );
});
