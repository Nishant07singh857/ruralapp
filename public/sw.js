/* Swasth service worker — PWA shell + offline support (Worker B, 60-day phase).
 *
 * CACHE STRATEGY (PHI safety first):
 *  - App shell (/, /offline.html, manifest, icons): precached on install.
 *    Navigations are NETWORK-FIRST; the cached shell / offline page is only
 *    a fallback when the network fails. We never serve a stale logged-in
 *    page in preference to the network.
 *  - /_next/static/* (content-hashed JS/CSS/fonts): cache-first, immutable.
 *  - Images: stale-while-revalidate (capped by cache version rotation).
 *  - API (/api/*): NEVER cached, no exceptions (HIGH 25). Every API
 *    response here is auth-gated and potentially per-user (coupons,
 *    orders, prescriptions, profile, notifications, auth, payments,
 *    even catalogue reads carry the session), so there is deliberately
 *    NO API allowlist: network-only, and offline the caller gets an
 *    honest 503 JSON {code:'OFFLINE'} instead of stale medical data.
 *    Only static/public assets (shell, hashed bundles, icons, images)
 *    are ever stored.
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

const CACHE_VERSION = 'v4' // v4: image-cache cap + font cache + honest offline page
const SHELL_CACHE = `swasth-shell-${CACHE_VERSION}`
const STATIC_CACHE = `swasth-static-${CACHE_VERSION}`
const IMAGE_CACHE = `swasth-images-${CACHE_VERSION}`
const KNOWN_CACHES = [SHELL_CACHE, STATIC_CACHE, IMAGE_CACHE]

const SHELL_URLS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/logo.svg',
  '/icons/icon.svg',
  '/icons/icon-maskable.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
]

function offlineJson() {
  return new Response(
    JSON.stringify({
      success: false,
      error: {
        code: 'OFFLINE',
        message: 'आप offline हैं। Internet आते ही saved काम भेज दिया जाएगा। / You are offline. Saved work will send when internet returns.',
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
  // Logout / user switch on a shared device: drop every cache so no
  // shell/image from the previous user survives (HIGH 25).
  if (event.data && event.data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    )
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return // writes: network only, never cached

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return // cross-origin: untouched

  // --- API: network-only, NEVER cached (per-user/PHI, HIGH 25) ---
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request)
        } catch {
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
          // Sirf home ke liye shell; baaki route par offline page —
          // har URL par home dikhana jhootha "wahi page khula" hai.
          if (url.pathname === '/') {
            const shell = await caches.match('/', { cacheName: SHELL_CACHE })
            if (shell) return shell
          }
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

  // --- Fonts: cache-first (self-hosted, versioned by CACHE_VERSION) ---
  if (url.pathname.startsWith('/fonts/') || request.destination === 'font') {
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

  // --- Images / icons / manifest: stale-while-revalidate, capped ---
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
          .then(async (response) => {
            if (response.ok) {
              await cache.put(request, response.clone())
              // Cap: sabse purani entries pehle niklein (60 max).
              const keys = await cache.keys()
              await Promise.all(keys.slice(0, Math.max(0, keys.length - 60)).map((k) => cache.delete(k)))
            }
            return response
          })
          .catch(() => cached)
        return cached || network
      })()
    )
  }
})
