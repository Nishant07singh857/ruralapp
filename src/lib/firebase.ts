// Firebase web SDK client (browser only).
// Used for: FCM web push notifications + Firestore realtime events.
// Server-side admin SDK not available (no service account creds).

import { initializeApp, FirebaseApp } from 'firebase/app'
import { getMessaging, Messaging, isSupported } from 'firebase/messaging'
import { getFirestore, Firestore } from 'firebase/firestore'
import { getStorage, FirebaseStorage } from 'firebase/storage'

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
let _firestore: Firestore | null = null
let _storage: FirebaseStorage | null = null

export function getFirebaseApp(): FirebaseApp {
  if (_app) return _app
  _app = initializeApp(firebaseConfig)
  return _app
}

// FCM messaging (only in browser + only if supported)
export async function getFcmMessaging(): Promise<Messaging | null> {
  if (_messaging) return _messaging
  if (typeof window === 'undefined') return null
  try {
    const supported = await isSupported()
    if (!supported) return null
    getFirebaseApp()
    _messaging = getMessaging()
    return _messaging
  } catch (e) {
    console.error('[firebase] FCM not supported:', e)
    return null
  }
}

// Firestore (client-side; for realtime order status sync)
export function getFcmFirestore(): Firestore {
  if (_firestore) return _firestore
  getFirebaseApp()
  _firestore = getFirestore()
  return _firestore
}

// Firebase Storage (alternative to Supabase Storage)
export function getFcmStorage(): FirebaseStorage {
  if (_storage) return _storage
  getFirebaseApp()
  _storage = getStorage()
  return _storage
}

// VAPID key for FCM web push. Generate via Firebase Console → Project settings → Cloud Messaging → Web Push Certificates.
// Not provided by user — placeholder. Without this, web push won't work end-to-end.
// Will be set by user via NEXT_PUBLIC_FIREBASE_VAPID_KEY env var.
export const FCM_VAPID_KEY = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || ''
