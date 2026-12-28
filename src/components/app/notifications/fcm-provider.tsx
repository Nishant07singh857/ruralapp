'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
// @/lib/firebase is dynamic-imported inside init() so the Firebase SDK
// stays out of the initial bundle (perf, Worker E).

// FcmProvider wraps the app and:
// 1. If permission was ALREADY granted (topbar opt-in), gets an FCM
//    device token and registers it with the server. It never requests
//    permission itself.
// 2. Listens for foreground messages and shows toast notifications.
// 3. Registers the shared /sw.js service worker for background push.
//
// Best-effort: if FCM is unsupported (iOS Safari, in-app browsers, VAPID key
// missing, or notifications denied), the provider silently no-ops.

interface FcmMessagePayload {
  notification?: { title?: string; body?: string }
  data?: Record<string, string>
  from?: string
}

export function FcmProvider({ children }: { children: React.ReactNode }) {
  const session = useAppStore((s) => s.session)

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    if (!session?.userId) return
    let cancelled = false
    let unsubscribe: (() => void) | null = null

    async function init() {
      try {
        // 1. Notification permission gate
        if (!('Notification' in window)) {
          // unsupported — skip silently
          return
        }
        if (Notification.permission === 'denied') {
          // user already blocked; don't pester
          return
        }
        // 2. Register the ONE service worker on / scope: /sw.js imports
        // firebase-messaging-sw.js, so push + offline share a registration.
        // Registering the FCM file directly here would replace /sw.js and
        // kill PWA offline support (HIGH 25).
        let swReg: ServiceWorkerRegistration | null = null
        try {
          if ('serviceWorker' in navigator) {
            swReg = await navigator.serviceWorker.register(
              process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js',
              { scope: '/' },
            )
          }
        } catch (e) {
          // SW registration can fail on unsupported browsers — non-fatal
          if (process.env.NODE_ENV !== 'production') console.warn('[fcm] SW registration failed:', e)
        }

        // 3. VAPID/config gate BEFORE loading the Firebase SDK — when
        // push is not configured, no SDK download and no console spam.
        const { getFcmMessaging, FCM_VAPID_KEY } = await import('@/lib/firebase')
        if (!FCM_VAPID_KEY) return
        const messaging = await getFcmMessaging()
        if (!messaging) {
          // FCM not supported / not configured
          return
        }

        // 4. Request permission if not already granted
        if (Notification.permission === 'default') {
          // Don't request here automatically — user must explicitly opt-in via the topbar button.
          // Skipping auto-request to be less intrusive.
          return
        }
        if (Notification.permission !== 'granted') {
          return
        }

        // 5. Get the device token (using firebase/messaging v9 modular API via dynamic import)
        let token: string | null = null
        try {
          const { getToken, onMessage } = await import('@firebase/messaging')
          token = await getToken(messaging, {
            vapidKey: FCM_VAPID_KEY,
            serviceWorkerRegistration: swReg || undefined,
          })
          if (!token) {
            if (process.env.NODE_ENV !== 'production') console.warn('[fcm] no token returned')
            return
          }
          if (cancelled) return

          // 6. Register the token with our backend
          try {
            await api.post('/devices/register-token', { token })
          } catch (e: any) {
            // Non-fatal — token will be re-registered on next refresh
            if (process.env.NODE_ENV !== 'production') console.warn('[fcm] token register failed:', e?.message)
          }

          // 7. Listen for foreground messages and toast
          unsubscribe = onMessage(messaging, (payload: FcmMessagePayload) => {
            const title = payload?.notification?.title || payload?.data?.title || 'Swasth'
            const body = payload?.notification?.body || ''
            toast(title, { description: body })
            // Also dispatch a window event so the topbar bell can refresh
            window.dispatchEvent(new CustomEvent('swasth:order-status', { detail: payload?.data || {} }))
          })
        } catch (e: any) {
          if (process.env.NODE_ENV !== 'production') console.warn('[fcm] getToken failed:', e?.message)
        }
      } catch { /* best-effort */ }
    }

    init()
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [session?.userId])

  // Provider is invisible — always render children
  return <>{children}</>
}
