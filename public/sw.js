// Calibrall Service Worker
// Version: 1.0.15
// Brand: Every call, on record.

const CACHE_VERSION = 'calibrall-v1.0.15';
const PRECACHE_NAME = `calibrall-precache-${CACHE_VERSION}`;
const STATIC_CACHE_NAME = `calibrall-static-${CACHE_VERSION}`;

const PRECACHE_ASSETS = [
  '/offline',
  '/manifest.webmanifest',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-512x512-maskable.png',
  '/icons/apple-touch-icon.png',
  '/favicon-32x32.png',
  '/favicon.ico',
  '/assets/aistudio/calibrall-profile-light_3415fbe5.png',
  '/assets/aistudio/calibrall-logo-dark_efdad7d9.png'
];

const MAX_IMAGE_ENTRIES = 100;

// Helper to limit cache size
async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      await cache.delete(keys[0]);
      trimCache(cacheName, maxItems);
    }
  } catch (err) {
    // Non-fatal cache trim error
  }
}

// 1. Install lifecycle: precache the offline page and static icons and activate immediately
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE_NAME)
      .then((cache) => {
        return cache.addAll(PRECACHE_ASSETS).catch((err) => {
          console.warn('[SW] Precache asset fetch failure:', err);
        });
      })
      .then(() => self.skipWaiting())
  );
});

// 2. Activate lifecycle: clean up stale cache versions & auto-unregister in dev
self.addEventListener('activate', (event) => {
  const isDev =
    self.location.hostname.includes('ais-dev') ||
    self.location.hostname === 'localhost' ||
    self.location.hostname === '127.0.0.1' ||
    self.location.hostname === '0.0.0.0';

  if (isDev) {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.claim())
    );
    return;
  }

  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== PRECACHE_NAME && key !== STATIC_CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(() => self.clients.claim())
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

// 4. Fetch routing
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // In development, preview (ais-dev), or local environments, never intercept requests
  if (
    self.location.hostname.includes('ais-dev') ||
    self.location.hostname === 'localhost' ||
    self.location.hostname === '127.0.0.1' ||
    self.location.hostname === '0.0.0.0'
  ) {
    return;
  }

  // Ignore non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // Ignore browser extensions and non-http(s) schemes
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // Never intercept requests carrying cookies or authorization headers
  if (request.headers.get('cookie') || request.headers.get('authorization')) {
    return;
  }

  // Never intercept React Server Component requests, prefetch, or router transitions
  if (
    request.headers.get('RSC') === '1' ||
    request.headers.get('Next-Router-State-Tree') ||
    request.headers.get('Next-Router-Prefetch') ||
    url.searchParams.has('_rsc')
  ) {
    return;
  }

  // Never cache or intercept /auth, /api, OAuth callback params, payment flows, or auth hosts
  if (
    url.pathname === '/auth' ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.includes('/auth') ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.searchParams.has('code') ||
    url.searchParams.has('token_hash') ||
    url.searchParams.has('sb_flow_id') ||
    url.searchParams.has('error_code') ||
    url.pathname.includes('/login') ||
    url.pathname.includes('/signup') ||
    url.pathname.includes('/forgot-password') ||
    url.pathname.includes('/reset-password') ||
    url.pathname.includes('/payment') ||
    url.pathname.includes('/stripe') ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('accounts.google.com')
  ) {
    return; // Pass through directly to network
  }

  // Navigation requests (HTML pages): never cache or serve a cached app shell so auth state cannot go stale
  if (request.mode === 'navigate') {
    return;
  }

  // Bypass hot-reload, webpack chunks, and development-only requests
  if (
    url.pathname.includes('webpack') ||
    url.pathname.includes('hot-update') ||
    url.pathname.includes('_next/webpack-hmr')
  ) {
    return;
  }

  // Static assets (Next.js chunks, fonts, images, club crests, icons)
  // Policy: Stale-While-Revalidate with caching, respecting no-store responses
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
      url.pathname.endsWith('.js') ||
      url.hostname.includes('crests.football-data.org') ||
      url.hostname.includes('api-sports.io'));

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) {
          const contentType = cached.headers.get('content-type') || '';
          // Discard corrupted cached responses (e.g. HTML served for JS)
          if (url.pathname.endsWith('.js') && contentType.includes('text/html')) {
            const cache = await caches.open(STATIC_CACHE_NAME);
            cache.delete(request).catch(() => {});
          } else {
            return cached;
          }
        }

        try {
          const networkResponse = await fetch(request);
          const cc = networkResponse?.headers?.get('cache-control') || '';
          if (networkResponse && networkResponse.status === 200 && !cc.includes('no-store')) {
            const contentType = networkResponse.headers.get('content-type') || '';
            // Only cache valid assets that are not HTML error pages
            if (!contentType.includes('text/html') || !url.pathname.endsWith('.js')) {
              const cache = await caches.open(STATIC_CACHE_NAME);
              cache.put(request, networkResponse.clone());
              trimCache(STATIC_CACHE_NAME, MAX_IMAGE_ENTRIES);
            }
          }
          return networkResponse;
        } catch (err) {
          if (cached) return cached;
          // Do not synthesize empty 404 for scripts/chunks: let network failure bubble
          // so webpack runtime knows it was a connection issue rather than a missing module
          throw err;
        }
      })()
    );
    return;
  }
});
