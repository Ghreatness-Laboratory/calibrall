// Calibrall Service Worker
// Version: 1.0.15
// Brand: Every call, on record.
// Policy: Cache static assets only. Never cache HTML navigations, API routes, auth endpoints, or no-store responses.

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
      trimCache(cacheName, maxItems);
    }
  } catch (_) {
    // Non-fatal cache trim error
  }
}

// 1. Install lifecycle: precache core static branding/manifest assets only
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(PRECACHE_NAME)
      .then((cache) =>
        cache.addAll(PRECACHE_ASSETS).catch((err) => {
          console.warn('[SW] Precache asset fetch failure:', err);
        })
      )
      .then(() => self.skipWaiting())
  );
});

// 2. Activate lifecycle: purge old cache versions & any legacy HTML/data caches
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

// 3. User-controlled update & logout cache purge
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(caches.delete(STATIC_CACHE_NAME));
  }
});

// 4. Fetch routing: static assets ONLY; HTML, API, auth, RSC, and no-store responses go straight to network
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

  if (request.method !== 'GET') {
    return;
  }

  // Never intercept or cache HTML document navigations
  if (request.mode === 'navigate' || request.destination === 'document') {
    return;
  }

  const url = new URL(request.url);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // Never intercept React Server Component requests, prefetch payloads, or hot-reload chunks
  if (
    request.headers.get('RSC') === '1' ||
    request.headers.get('Next-Router-State-Tree') ||
    request.headers.get('Next-Router-Prefetch') ||
    url.searchParams.has('_rsc') ||
    url.pathname.includes('webpack') ||
    url.pathname.includes('hot-update') ||
    url.pathname.includes('_next/webpack-hmr')
  ) {
    return;
  }

  // Never intercept or cache API routes, auth flows, payment flows, or dynamic user routes
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/auth' ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.includes('/auth') ||
    url.pathname.includes('/login') ||
    url.pathname.includes('/signup') ||
    url.pathname.includes('/forgot-password') ||
    url.pathname.includes('/reset-password') ||
    url.pathname.includes('/payment') ||
    url.pathname.includes('/stripe') ||
    url.searchParams.has('code') ||
    url.searchParams.has('token_hash') ||
    url.searchParams.has('sb_flow_id') ||
    url.searchParams.has('error_code') ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('accounts.google.com')
  ) {
    return;
  }

  const isStaticAsset =
    url.pathname !== '/sw.js' &&
    (url.pathname.startsWith('/_next/static/') ||
      url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/crests/') ||
      url.pathname.includes('/storage/v1/object/public/crests/') ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.webp') ||
      url.pathname.endsWith('.jpg') ||
      url.pathname.endsWith('.svg') ||
      url.pathname.endsWith('.ico') ||
      url.pathname.endsWith('.woff2') ||
      url.pathname.endsWith('.css') ||
      url.pathname.endsWith('.js'));

  if (!isStaticAsset) {
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) {
        const contentType = cached.headers.get('content-type') || '';
        if (url.pathname.endsWith('.js') && contentType.includes('text/html')) {
          const cache = await caches.open(STATIC_CACHE_NAME);
          cache.delete(request).catch(() => {});
        } else {
          return cached;
        }
      }

      const networkResponse = await fetch(request);
      if (networkResponse && networkResponse.status === 200) {
        const cacheControl = networkResponse.headers.get('cache-control') || '';
        const contentType = networkResponse.headers.get('content-type') || '';
        const isValidAsset = !contentType.includes('text/html');
        if (!cacheControl.includes('no-store') && isValidAsset) {
          const cache = await caches.open(STATIC_CACHE_NAME);
          cache.put(request, networkResponse.clone());
          trimCache(STATIC_CACHE_NAME, MAX_STATIC_ENTRIES);
        }
      }
      return networkResponse;
    })()
  );
});
