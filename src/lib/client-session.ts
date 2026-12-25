'use client'

// Client session hygiene (HIGH 25, shared rural phones):
//  - session + cart (PHI) live in memory only, never localStorage;
//    after a reload the session is restored from the httpOnly cookie.
//  - logout unregisters the FCM token (server row + Firebase deleteToken),
//    clears the React Query cache, the cart, per-user localStorage AND
//    sessionStorage PHI keys and service-worker caches — before/while
//    the server session ends.
//  - Offline queues (patient outbox, ASHA queue) are NOT deleted on
//    logout: unsynced clinical/order data must survive for the same
//    user re-logging in. Instead every queued item is bound to its
//    owner's userId and is invisible + unsyncable to any other account
//    on the shared phone (see src/lib/offline/outbox.ts and
//    src/components/app/asha/offline-queue.ts).
import { api } from '@/lib/api-client'
import { clearQueryCache } from '@/lib/query/client'
import { applyServerPreferredLanguage, useAppStore } from '@/store/app-store'
import type { MockSession } from '@/lib/session'

/** localStorage keys that must not survive logout (exact + prefixes). */
export const LOGOUT_CLEAR_KEYS = [
  'swasth-session', // legacy persisted session
  'swasth-pending-voice', // may hold a spoken PHI transcript
  'swasth-rx-draft', // doctor Rx draft: diagnosis/allergy/notes (PHI)
  'swasth-delivery', // saved delivery address + pincode (PHI)
] as const
export const LOGOUT_CLEAR_PREFIXES = [
  'swasth-ph-draft:', // pharmacy form drafts (inventory; assisted is session)
  'swasth-doc-draft:', // doctor clinic-setup draft
  'swasth-lab-draft:', // lab add-test draft
  'swasth-last-role:',
  'swasth-role-voice:',
  'swasth-ui-mode:',
] as const

/**
 * sessionStorage keys that must not survive logout. sessionStorage
 * survives a same-tab logout -> next-user-login on a shared phone, so
 * every PHI-bearing stash is wiped: ASHA member context + referral
 * draft (names, danger signs), medicine-request draft, support reply
 * drafts, pharmacy forecast snapshot, pending voice intent/transcript
 * and the forgot-password email. Non-PHI keys (error-page reload
 * guard) are left alone.
 */
export const LOGOUT_CLEAR_SESSION_KEYS = [
  'swasth-asha-member-ctx',
  'swasth-asha-referral-draft',
  'swasth-request-draft',
  'swasth-pending-voice',
  'swasth-voice-autostart',
  'swasth-forgot-email',
] as const
export const LOGOUT_CLEAR_SESSION_PREFIXES = [
  'swasth-ph-draft:', // assisted-order draft: patient phone (PHI)
  'support-draft-', // admin support reply drafts (may quote PHI)
  'swasth-forecast-', // pharmacy forecast snapshot per pharmacy
  'swasth-role-voice:', // per-user voice-guidance marker
] as const

function clearStorageKeys(
  storage: Storage | null | undefined,
  keys: readonly string[],
  prefixes: readonly string[],
): void {
  if (!storage) return
  try {
    for (const key of keys) storage.removeItem(key)
    const doomed: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && prefixes.some((p) => key.startsWith(p))) doomed.push(key)
    }
    for (const key of doomed) storage.removeItem(key)
  } catch { /* private mode */ }
}

export function clearPerUserLocalStorage(storage: Storage | null | undefined): void {
  clearStorageKeys(storage, LOGOUT_CLEAR_KEYS, LOGOUT_CLEAR_PREFIXES)
}

export function clearPerUserSessionStorage(storage: Storage | null | undefined): void {
  clearStorageKeys(storage, LOGOUT_CLEAR_SESSION_KEYS, LOGOUT_CLEAR_SESSION_PREFIXES)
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
  clearPerUserSessionStorage(typeof window !== 'undefined' ? window.sessionStorage : null)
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
    // Session restore is a login for language purposes (re-audit 2B).
    applyServerPreferredLanguage(res.user.preferredLanguage)
    return session
  } catch {
    return null
  }
}
