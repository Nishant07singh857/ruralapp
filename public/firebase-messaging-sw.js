// firebase-messaging-sw.js
// Service worker for Firebase Cloud Messaging (web push background notifications).
// Loaded from `/` scope. Configured via env-exposed config.
// NOTE: importScripts is used (compat build) because ES modules in SW are
// not supported in all browsers and Next.js doesn't bundle this file.

importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-app-compat.js')
importScripts('https://www.gstatic.com/firebasejs/10.7.0/firebase-messaging-compat.js')

// FCM SW config — duplicated here because service workers can't read process.env.
// Pull from window.__firebase_config if present, else fall back to defaults.
// (These are public client keys, safe to expose.)
const firebaseConfig = (self.__firebase_config && typeof self.__firebase_config === 'object')
  ? self.__firebase_config
  : {
      apiKey: 'AIzaSyBA7TE31UP5RfpnxWH89BMH3Xg6h0ysb_o',
      authDomain: 'medical-82e36.firebaseapp.com',
      projectId: 'medical-82e36',
      storageBucket: 'medical-82e36.firebasestorage.app',
      messagingSenderId: '610376817109',
      appId: '1:610376817109:web:ad8c8c8614bf4963f5055c',
      measurementId: 'G-R4PH8ZG20B',
    }

try {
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
  console.warn('[firebase-messaging-sw] init failed:', e)
}
