'use client'

import * as React from 'react'

/**
 * Service worker registration (production only) + update detection.
 *
 * Mount point needed (worker A / coordinator): render <ServiceWorkerRegister/>
 * from src/components/app/common/offline-banner.tsx once in app-shell.tsx or
 * layout.tsx, and add to layout metadata:
 *   manifest: '/manifest.webmanifest',
 *   themeColor: '#0e7a5f',
 *   appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Swasth' }
 * plus <html lang="hi"> for Hindi-first.
 *
 * Note: /sw.js imports firebase-messaging-sw.js so FCM push keeps working
 * under the single '/' scope. The topbar FCM flow registers '/sw.js' too.
 */

export interface SwUpdateState {
  /** A new service worker is installed and waiting to activate. */
  updateReady: boolean
  /** Ask the waiting worker to activate, then reload on controllerchange. */
  applyUpdate: () => void
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  if (process.env.NODE_ENV !== 'production') return Promise.resolve(null)
  if (!('serviceWorker' in navigator)) return Promise.resolve(null)
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch((e) => {
        console.warn('[sw] registration failed:', e)
        return null
      })
  }
  return registrationPromise
}

/** Fire-and-forget registration for public/auth chrome. */
export function useRegisterServiceWorker(): void {
  React.useEffect(() => {
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => { void registerServiceWorker() }, { timeout: 4000 })
      : window.setTimeout(() => { void registerServiceWorker() }, 2000)
    return () => {
      if (window.cancelIdleCallback && typeof idle === 'number') window.cancelIdleCallback(idle)
    }
  }, [])
}

export function useServiceWorkerUpdate(): SwUpdateState {
  const [waiting, setWaiting] = React.useState<ServiceWorker | null>(null)

  React.useEffect(() => {
    let cancelled = false
    let reg: ServiceWorkerRegistration | null = null
    const onUpdateFound = () => {
      const installing = reg?.installing
      if (!installing) return
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller && !cancelled) {
          setWaiting(reg?.waiting ?? installing)
        }
      })
    }
    registerServiceWorker().then((r) => {
      if (!r || cancelled) return
      reg = r
      if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting)
      r.addEventListener('updatefound', onUpdateFound)
    })
    return () => {
      cancelled = true
      reg?.removeEventListener('updatefound', onUpdateFound)
    }
  }, [])

  const applyUpdate = React.useCallback(() => {
    if (!waiting) return
    const onControllerChange = () => window.location.reload()
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true })
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }, [waiting])

  return { updateReady: waiting !== null, applyUpdate }
}
