'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
// @/lib/firebase is dynamic-imported inside init() so the Firebase SDK
// stays out of the initial bundle (perf, Worker E).

// FcmProvider wraps the app and:
// 1. On mount (if a session exists), requests notification permission.
// 2. Gets an FCM device token and registers it with the server.
// 3. Listens for foreground messages and shows toast notifications.
// 4. Registers the firebase-messaging-sw.js service worker for background notifications.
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
  const [ready, setReady] = React.useState(false)

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    if (!session?.userId) {
      setReady(true)
      return
    }
    let cancelled = false
    let mountedToken: string | null = null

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
              process.env.NODE_ENV === 'production' ? '/sw.js' : '/firebase-messaging-sw.js',
              { scope: '/' },
            )
          }
        } catch (e) {
          // SW registration can fail on unsupported browsers — non-fatal
          console.warn('[fcm] SW registration failed:', e)
        }

        // 3. Get FCM messaging instance (lazy-load Firebase SDK)
        const { getFcmMessaging, FCM_VAPID_KEY } = await import('@/lib/firebase')
        const messaging = await getFcmMessaging()
        if (!messaging) {
          // FCM not supported
          return
        }
        if (!FCM_VAPID_KEY) {
          console.warn('[fcm] NEXT_PUBLIC_FIREBASE_VAPID_KEY not set — skipping token retrieval')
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
          const { getToken, onMessage } = await import('firebase/messaging')
          token = await getToken(messaging, {
            vapidKey: FCM_VAPID_KEY,
            serviceWorkerRegistration: swReg || undefined,
          })
          if (!token) {
            console.warn('[fcm] no token returned')
            return
          }
          if (cancelled) return
          mountedToken = token

          // 6. Register the token with our backend
          try {
            await api.post('/devices/register-token', { token })
          } catch (e: any) {
            // Non-fatal — token will be re-registered on next refresh
            console.warn('[fcm] token register failed:', e?.message)
          }

          // 7. Listen for foreground messages and toast
          onMessage(messaging, (payload: FcmMessagePayload) => {
            const title = payload?.notification?.title || 'Notification'
            const body = payload?.notification?.body || ''
            toast(title, { description: body })
            // Also dispatch a window event so the topbar bell can refresh
            window.dispatchEvent(new CustomEvent('swasth:order-status', { detail: payload?.data || {} }))
          })
        } catch (e: any) {
          console.warn('[fcm] getToken failed:', e?.message)
        }
      } finally {
        if (!cancelled) setReady(true)
      }
    }

    init()
    return () => {
      cancelled = true
      mountedToken = null
    }
  }, [session?.userId])

  // Provider is invisible — always render children
  return <>{children}</>
}
