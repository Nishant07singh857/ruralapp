'use client'

// Client session hygiene (HIGH 25, shared rural phones):
//  - session + cart (PHI) live in memory only, never localStorage;
//    after a reload the session is restored from the httpOnly cookie.
//  - logout unregisters the FCM token (server row + Firebase deleteToken),
//    clears the React Query cache, the cart, per-user localStorage keys
//    and service-worker caches — before/while the server session ends.
import { api } from '@/lib/api-client'
import { clearQueryCache } from '@/lib/query/client'
import { useAppStore } from '@/store/app-store'
import type { MockSession } from '@/lib/session'

/** localStorage keys that must not survive logout (exact + prefixes). */
export const LOGOUT_CLEAR_KEYS = [
  'swasth-session', // legacy persisted session
  'swasth-pending-voice', // may hold a spoken PHI transcript
] as const
export const LOGOUT_CLEAR_PREFIXES = [
  'swasth-last-role:',
  'swasth-role-voice:',
  'swasth-ui-mode:',
] as const

export function clearPerUserLocalStorage(storage: Storage | null | undefined): void {
  if (!storage) return
  try {
    for (const key of LOGOUT_CLEAR_KEYS) storage.removeItem(key)
    const doomed: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && LOGOUT_CLEAR_PREFIXES.some((p) => key.startsWith(p))) doomed.push(key)
    }
    for (const key of doomed) storage.removeItem(key)
  } catch { /* private mode */ }
}

/** Best-effort FCM unregister: server row first (needs auth), then Firebase. */
export async function unregisterFcmToken(): Promise<void> {
  try {
    await api.del('/devices/register-token')
  } catch { /* server logout also clears the token row */ }
  try {
    const { getFcmMessaging } = await import('@/lib/firebase')
    const messaging = await getFcmMessaging()
    if (messaging) {
      const { deleteToken } = await import('@firebase/messaging')
      await deleteToken(messaging)
    }
  } catch { /* unsupported / already gone */ }
}

async function clearServiceWorkerCaches(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    }
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_CACHES' })
  } catch { /* no SW */ }
}

/**
 * Full logout: unregister push, end the server session, then wipe every
 * client-side trace of the user. Local state is cleared even if the
 * network calls fail (offline shared phone must not stay signed in).
 */
export async function performLogout(): Promise<void> {
  await unregisterFcmToken()
  try {
    await api.post('/auth/logout', {})
  } catch { /* still clear locally below */ }
  clearQueryCache()
  clearPerUserLocalStorage(typeof window !== 'undefined' ? window.localStorage : null)
  void clearServiceWorkerCaches()
  const store = useAppStore.getState()
  store.clearCart()
  store.setSession(null)
}

/**
 * Restore the in-memory session from the httpOnly auth cookie after a
 * reload (session is not persisted to localStorage anymore). Returns the
 * session or null; never navigates — the shell guard decides routing.
 */
export async function restoreSessionFromCookie(): Promise<MockSession | null> {
  try {
    const res = await api.get<{ user: any; session: any }>('/auth')
    if (!res?.user || !res?.session?.userId) return null
    const session: MockSession = {
      userId: res.session.userId,
      role: res.session.role || res.user.role,
      name: res.user.name || '',
      email: res.user.email || '',
      pharmacyId: res.session.pharmacyId || res.user.pharmacy?.id || undefined,
      doctorId: res.session.doctorId || res.user.doctor?.id || undefined,
      patientId: res.session.patientId || res.user.patient?.id || undefined,
      labId: res.session.labId || undefined,
      roles: res.session.roles || undefined,
      familyMemberId: res.session.familyMemberId || undefined,
      assistedBy: res.session.assistedBy || undefined,
      scope: res.session.scope || undefined,
      mustChangePassword: Boolean(res.user.mustChangePassword || res.session.mustChangePassword),
    }
    useAppStore.setState({ session })
    return session
  } catch {
    return null
  }
}
