/* Swasth service worker — PWA shell + offline support (Worker B, 60-day phase).
 *
 * CACHE STRATEGY (PHI safety first):
 *  - App shell (/, /offline.html, manifest, icons): precached on install.
 *    Navigations are NETWORK-FIRST; the cached shell / offline page is only
 *    a fallback when the network fails. We never serve a stale logged-in
 *    page in preference to the network.
 *  - /_next/static/* (content-hashed JS/CSS/fonts): cache-first, immutable.
 *  - Images: stale-while-revalidate (capped by cache version rotation).
 *  - API (/api/*): NEVER cache PHI or auth responses.
 *      * Non-GET requests are never intercepted for caching (network only).
 *      * GETs are network-first. A response is stored ONLY if ALL hold:
 *          - path is on the public catalogue allowlist below,
 *          - status 200, no Set-Cookie header,
 *          - Cache-Control does not contain private / no-store / no-cache.
 *      * Everything else (orders, prescriptions, records, profile,
 *        notifications, auth, payments, ...) is network-only. Offline, the
 *        caller gets an honest 503 JSON {code:'OFFLINE'} instead of stale
 *        medical data.
 *  - Bump CACHE_VERSION on strategy changes; old caches are deleted on
 *    activate. Update flow: the page detects a waiting worker and offers
 *    "Update now" (postMessage SKIP_WAITING -> controllerchange -> reload);
 *    we do NOT skipWaiting automatically, so a patient mid-checkout is
 *    never reloaded without choosing it.
 *
 * FCM: firebase-messaging-sw.js is imported so push keeps working under this
 * single '/' scope registration (two SWs cannot share one scope). If the
 * Firebase CDN is unreachable at install time, push setup is skipped but
 * offline support still installs.
 */
try {
  importScripts('/firebase-messaging-sw.js')
} catch (e) {
  // Push unavailable (e.g. CDN blocked); offline/PWA still works.
}

const CACHE_VERSION = 'v2'
const SHELL_CACHE = `swasth-shell-${CACHE_VERSION}`
const STATIC_CACHE = `swasth-static-${CACHE_VERSION}`
const IMAGE_CACHE = `swasth-images-${CACHE_VERSION}`
const API_CACHE = `swasth-api-public-${CACHE_VERSION}`
const KNOWN_CACHES = [SHELL_CACHE, STATIC_CACHE, IMAGE_CACHE, API_CACHE]

const SHELL_URLS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/logo.svg',
  '/icons/icon.svg',
  '/icons/icon-maskable.svg',
]

// Public, non-PHI catalogue reads that may be cached for offline browsing.
// Deliberately narrow: anything patient-specific is excluded by default.
const PUBLIC_API_ALLOWLIST = [
  /^\/api\/v1\/medicines(\?|$)/,
  /^\/api\/v1\/medicines\/search(\?|$)/,
  /^\/api\/v1\/pharmacies(\?|$)/,
  /^\/api\/v1\/labs(\?|$)/,
  /^\/api\/v1\/coupons(\?|$)/,
]

function isCacheableApiResponse(response) {
  if (!response || response.status !== 200) return false
  if (response.headers.has('set-cookie')) return false
  const cc = (response.headers.get('cache-control') || '').toLowerCase()
  if (cc.includes('private') || cc.includes('no-store') || cc.includes('no-cache')) return false
  return true
}

function offlineJson() {
  return new Response(
    JSON.stringify({
      success: false,
      error: {
        code: 'OFFLINE',
        message: 'You are offline. Saved work will send when internet returns.',
      },
    }),
    { status: 503, headers: { 'Content-Type': 'application/json' } }
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .catch(() => {
        // A failed precache (e.g. first install on a flaky connection) must
        // not block activation; runtime caching will fill in later.
      })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => !KNOWN_CACHES.includes(k)).map((k) => caches.delete(k)))
      await self.clients.claim()
    })()
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return // writes: network only, never cached

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return // cross-origin: untouched

  // --- API: network-first, PHI/auth never cached ---
  if (url.pathname.startsWith('/api/')) {
    const allowlisted = PUBLIC_API_ALLOWLIST.some((re) => re.test(url.pathname + url.search))
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request)
          if (allowlisted && isCacheableApiResponse(response)) {
            const cache = await caches.open(API_CACHE)
            cache.put(request, response.clone())
          }
          return response
        } catch {
          if (allowlisted) {
            const cached = await caches.match(request, { cacheName: API_CACHE })
            if (cached) return cached
          }
          return offlineJson()
        }
      })()
    )
    return
  }

  // --- Navigations: network-first, shell/offline fallback ---
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request)
        } catch {
          const shell = await caches.match('/', { cacheName: SHELL_CACHE })
          if (shell) return shell
          const offline = await caches.match('/offline.html', { cacheName: SHELL_CACHE })
          if (offline) return offline
          return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })
        }
      })()
    )
    return
  }

  // --- Hashed static assets: cache-first ---
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request, { cacheName: STATIC_CACHE })
        if (cached) return cached
        const response = await fetch(request)
        if (response.ok) {
          const cache = await caches.open(STATIC_CACHE)
          cache.put(request, response.clone())
        }
        return response
      })()
    )
    return
  }

  // --- Images / icons / manifest: stale-while-revalidate ---
  if (
    request.destination === 'image' ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/logo.svg'
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(IMAGE_CACHE)
        const cached = await cache.match(request)
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone())
            return response
          })
          .catch(() => cached)
        return cached || network
      })()
    )
  }
})
