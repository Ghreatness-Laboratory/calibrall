// Calibrall Service Worker
// Version: 1.0.15
// Policy: Cache static assets only — NEVER HTML documents, API responses, or auth endpoints.

const CACHE_VERSION = 'calibrall-v1.0.15';
const PRECACHE_NAME = `calibrall-precache-${CACHE_VERSION}`;
const STATIC_CACHE_NAME = `calibrall-static-${CACHE_VERSION}`;

const PRECACHE_ASSETS = [
  '/manifest.webmanifest',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-512x512-maskable.png',
  '/icons/apple-touch-icon.png',
  '/favicon-32x32.png',
  '/favicon.ico',
  '/assets/aistudio/calibrall-profile-light_3415fbe5.png',
  '/assets/aistudio/calibrall-logo-dark_efdad7d9.png',
];

const MAX_STATIC_ENTRIES = 120;

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      await cache.delete(keys[0]);
      if (keys.length - 1 > maxItems) {
        await trimCache(cacheName, maxItems);
      }
    }
  } catch {
    // Non-fatal cache trim error
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(PRECACHE_NAME)
      .then((cache) =>
        cache.addAll(PRECACHE_ASSETS).catch(() => {
          // Ignore individual precache failures
        })
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const isDev =
    self.location.hostname.includes('ais-dev') ||
    self.location.hostname === 'localhost' ||
    self.location.hostname === '127.0.0.1' ||
    self.location.hostname === '0.0.0.0';

  if (isDev) {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.claim())
    );
    return;
  }

  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== PRECACHE_NAME && key !== STATIC_CACHE_NAME) {
              return caches.delete(key);
            }
            return null;
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(caches.delete(STATIC_CACHE_NAME));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (
    self.location.hostname.includes('ais-dev') ||
    self.location.hostname === 'localhost' ||
    self.location.hostname === '127.0.0.1' ||
    self.location.hostname === '0.0.0.0'
  ) {
    return;
  }

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never intercept or cache HTML navigations, RSC payloads, API routes, or auth flows
  const acceptHeader = request.headers.get('accept') || '';
  if (
    request.mode === 'navigate' ||
    acceptHeader.includes('text/html') ||
    request.headers.get('RSC') === '1' ||
    request.headers.get('Next-Router-State-Tree') ||
    request.headers.get('Next-Router-Prefetch') ||
    url.searchParams.has('_rsc') ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/auth' ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.includes('/auth') ||
    url.searchParams.has('code') ||
    url.searchParams.has('token_hash') ||
    url.searchParams.has('sb_flow_id') ||
    url.searchParams.has('error_code') ||
    url.pathname.includes('webpack') ||
    url.pathname.includes('hot-update') ||
    url.pathname === '/sw.js' ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('accounts.google.com')
  ) {
    return;
  }

  // Static assets only: hashed Next bundles, images, crests, icons, fonts, CSS
  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/crests/') ||
    /\.(?:png|webp|jpe?g|svg|ico|woff2?|css|js)$/i.test(url.pathname) ||
    url.hostname.includes('crests.football-data.org') ||
    url.hostname.includes('api-sports.io');

  if (!isStaticAsset) return;

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) {
        const contentType = cached.headers.get('content-type') || '';
        if (contentType.includes('text/html')) {
          const cache = await caches.open(STATIC_CACHE_NAME);
          await cache.delete(request).catch(() => {});
        } else {
          return cached;
        }
      }

      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.status === 200) {
        const contentType = networkResponse.headers.get('content-type') || '';
        if (!contentType.includes('text/html')) {
          const cache = await caches.open(STATIC_CACHE_NAME);
          await cache.put(request, networkResponse.clone());
          void trimCache(STATIC_CACHE_NAME, MAX_STATIC_ENTRIES);
        }
      }
      return networkResponse;
    })()
  );
});
