// firebase-messaging-sw.js
// Service worker for Firebase Cloud Messaging (web push background notifications).
// Loaded from `/` scope via /sw.js importScripts.
// Config must be injected as self.__firebase_config by the deployment;
// there is deliberately NO hardcoded fallback project — an old project's
// keys here would silently attach push to the wrong Firebase app.
// Without config this file is a quiet no-op (no CDN download either).

const firebaseConfig = (self.__firebase_config && typeof self.__firebase_config === 'object'
  && self.__firebase_config.apiKey && self.__firebase_config.projectId)
  ? self.__firebase_config
  : null

if (firebaseConfig) {
  // importScripts is used (compat build) because ES modules in SW are
  // not supported in all browsers and Next.js doesn't bundle this file.
  importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-app-compat.js')
  importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-messaging-compat.js')
}

try {
  if (!firebaseConfig) throw new Error('FCM not configured')
  firebase.initializeApp(firebaseConfig)
  const messaging = firebase.messaging()

  // Background message handler — display a notification
  messaging.onBackgroundMessage((payload) => {
    const notificationTitle = payload?.notification?.title || payload?.data?.title || 'Swasth notification'
    const notificationOptions = {
      body: payload?.notification?.body || payload?.data?.body || '',
      icon: '/logo.svg',
      badge: '/logo.svg',
      data: payload?.data || {},
      tag: payload?.data?.tag || 'swasth-default',
      requireInteraction: !!(payload?.data && (payload.data.requireInteraction === 'true' || payload.data.priority === 'high')),
    }
    self.registration.showNotification(notificationTitle, notificationOptions)
  })

  // Notification click handler — focus or open the app
  self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const targetUrl = (event.notification.data && event.notification.data.url) || '/'
    event.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        })
        for (const client of allClients) {
          if ('focus' in client) {
            client.focus()
            if (client.url && 'navigate' in client) {
              try { await client.navigate(targetUrl) } catch {}
            }
            return
          }
        }
        if (self.clients.openWindow) {
          await self.clients.openWindow(targetUrl)
        }
      })()
    )
  })
} catch (e) {
  // FCM not initialized — service worker still functional for other uses
  // Quiet: unconfigured push is a supported state, not an error.
}
