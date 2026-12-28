// Firebase web SDK client (browser only). FCM web push ONLY.
// Perf (10/10): firebase/firestore + firebase/storage were imported here
// but used nowhere — they dragged ~100 KB gzip into the FCM chunk (the
// largest chunk in the build, over budget). Removed; re-add behind a
// dynamic import only when a feature actually uses them.

import { initializeApp, FirebaseApp } from '@firebase/app'
import { getMessaging, Messaging, isSupported } from '@firebase/messaging'

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
}

let _app: FirebaseApp | null = null
let _messaging: Messaging | null = null

export function getFirebaseApp(): FirebaseApp {
  if (_app) return _app
  _app = initializeApp(firebaseConfig)
  return _app
}

// FCM messaging (only in browser + only if supported)
export async function getFcmMessaging(): Promise<Messaging | null> {
  if (_messaging) return _messaging
  if (typeof window === 'undefined') return null
  // No Firebase project configured = web push off, quietly. Trying
  // anyway spammed a console error on every page (senior tester).
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId || !firebaseConfig.appId) return null
  try {
    const supported = await isSupported()
    if (!supported) return null
    getFirebaseApp()
    _messaging = getMessaging()
    return _messaging
  } catch (e) {
    if (process.env.NODE_ENV !== 'production') console.warn('[firebase] FCM not supported:', e)
    return null
  }
}


// VAPID key for FCM web push. Generate via Firebase Console → Project settings → Cloud Messaging → Web Push Certificates.
// Not provided by user — placeholder. Without this, web push won't work end-to-end.
// Will be set by user via NEXT_PUBLIC_FIREBASE_VAPID_KEY env var.
export const FCM_VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || ''
