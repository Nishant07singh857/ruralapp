'use client'

/**
 * Offline outbox (IndexedDB) for medicine-request and order drafts.
 *
 * Honesty rules:
 *  - A draft is never silently dropped. It leaves the outbox only after the
 *    server accepts it (2xx) or the user explicitly discards it.
 *  - Server rejection (4xx) marks the draft `failed` with the server's
 *    message kept on the draft so the UI can show exactly what happened.
 *  - Network failure / 5xx / 429 keeps the draft `pending` for retry.
 *  - Every draft carries a client-generated idempotency key that is sent on
 *    every attempt; both /medicine-requests and /orders/create dedupe on it
 *    server-side, so a retry after an ambiguous failure cannot double-post.
 *  - Online-payment order drafts are NOT auto-synced (payment must happen
 *    live); they are marked failed with an explanatory code instead of
 *    creating an unpaid order behind the user's back. COD drafts sync.
 *  - Shared-phone user binding: every draft is stamped with its owner's
 *    userId at enqueue. Logout does NOT delete drafts (the same user
 *    re-logging in must find their unsynced order/request intact), but
 *    list/sync only ever expose drafts owned by the CURRENT session —
 *    another account on the same phone can neither see (medicine names
 *    are PHI) nor sync (orders would post under the wrong patient)
 *    them. Legacy drafts written before binding existed have no owner
 *    and are inert: never shown or synced under any account, because
 *    ownership cannot be proven on a shared device.
 *
 * Worker C / coordinator: call `enqueueMedicineRequest(payload)` /
 * `enqueueOrderDraft(payload)` from the create/checkout flows when offline
 * (or on a NETWORK_ERROR), and mount <OfflineBanner/> + <PendingDraftsList/>
 * (src/components/app/common/offline-banner.tsx) so status is visible.
 */

import { api } from '@/lib/api-client'

export type OutboxKind = 'medicine-request' | 'order-draft'
export type OutboxStatus = 'pending' | 'syncing' | 'failed'

export interface MedicineRequestPayload {
  medicineName: string
  medicineId?: string
  quantity: number
  radiusKm?: number
  lat?: number
  lng?: number
  pincode?: string | null
  notes?: string
  prescriptionId?: string
  [key: string]: unknown
}

export interface OrderDraftPayload {
  pharmacyId: string
  items: Array<{
    medicineId?: string
    medicineName: string
    quantity: number
    price: number
    mrp?: number
  }>
  fulfilmentType: 'DELIVERY' | 'PICKUP'
  deliveryAddress?: string
  deliveryPincode?: string
  paymentMethod?: string
  couponCode?: string
  prescriptionId?: string
  idempotencyKey?: string
  [key: string]: unknown
}

export interface OutboxDraft {
  id: string
  kind: OutboxKind
  /** Owner binding (shared phone): only this user may see/sync it. */
  ownerUserId?: string | null
  /** Sent to the server on every attempt; server dedupes on this key. */
  idempotencyKey: string
  payload: MedicineRequestPayload | OrderDraftPayload
  /** Short human label for the pending list (e.g. medicine name). */
  label: string
  status: OutboxStatus
  attempts: number
  createdAt: number
  updatedAt: number
  /** Last server/network error message, shown to the user verbatim. */
  lastError?: string
  /** Machine code: OFFLINE | SERVER_REJECTED | LOGIN_NEEDED | ONLINE_PAYMENT | NETWORK */
  lastErrorCode?: string
}

export const OUTBOX_CHANGED_EVENT = 'swasth:outbox-changed'

const DB_NAME = 'swasth-offline'
const DB_VERSION = 1
const STORE = 'outbox'

function emitChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OUTBOX_CHANGED_EVENT))
  }
}

export function subscribeOutbox(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
  return () => window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available on this device/browser.'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('status', 'status', { unique: false })
        store.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open offline storage.'))
  })
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = run(transaction.objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Offline storage error.'))
      transaction.onerror = () => reject(transaction.error ?? new Error('Offline storage error.'))
    })
  } finally {
    db.close()
  }
}

/** Current session userId, or null when logged out / unavailable. */
async function currentOwnerUserId(): Promise<string | null> {
  try {
    const { useAppStore } = await import('@/store/app-store')
    return useAppStore.getState().session?.userId ?? null
  } catch {
    return null
  }
}

/** Pure owner check (unit-tested): unbound legacy drafts match nobody. */
export function draftVisibleTo(
  draft: Pick<OutboxDraft, 'ownerUserId'>,
  userId: string | null | undefined,
): boolean {
  return Boolean(userId) && draft.ownerUserId === userId
}

export function filterDraftsForUser<T extends Pick<OutboxDraft, 'ownerUserId'>>(
  drafts: readonly T[],
  userId: string | null | undefined,
): T[] {
  return drafts.filter((d) => draftVisibleTo(d, userId))
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function enqueue(
  kind: OutboxKind,
  payload: MedicineRequestPayload | OrderDraftPayload,
  label: string
): Promise<OutboxDraft> {
  const now = Date.now()
  // HIGH-20: preserve a caller-supplied idempotency key (checkout's
  // per-pharmacy key) so an offline sync replays the SAME order the
  // online attempt may already have created, instead of duplicating it
  // under a fresh key.
  const suppliedKey = (payload as { idempotencyKey?: unknown }).idempotencyKey
  const draft: OutboxDraft = {
    id: newId(),
    kind,
    ownerUserId: await currentOwnerUserId(),
    idempotencyKey: typeof suppliedKey === 'string' && suppliedKey.trim() ? suppliedKey.trim() : newId(),
    payload,
    label,
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  }
  await tx('readwrite', (store) => store.put(draft))
  emitChanged()
  return draft
}

export function enqueueMedicineRequest(payload: MedicineRequestPayload): Promise<OutboxDraft> {
  return enqueue('medicine-request', payload, payload.medicineName)
}

export function enqueueOrderDraft(payload: OrderDraftPayload): Promise<OutboxDraft> {
  const label = payload.items.map((i) => i.medicineName).join(', ') || 'Order'
  return enqueue('order-draft', payload, label)
}

export async function listDrafts(): Promise<OutboxDraft[]> {
  const all = await tx<OutboxDraft[]>('readonly', (store) => store.getAll() as IDBRequest<OutboxDraft[]>)
  const sorted = (all ?? []).sort((a, b) => a.createdAt - b.createdAt)
  // Shared phone: only the current owner's drafts are ever listed.
  return filterDraftsForUser(sorted, await currentOwnerUserId())
}

export async function pendingCount(): Promise<number> {
  const drafts = await listDrafts()
  return drafts.filter((d) => d.status !== 'syncing').length
}

/** Explicit user action only — the outbox itself never discards drafts. */
export async function discardDraft(id: string): Promise<void> {
  await tx('readwrite', (store) => store.delete(id))
  emitChanged()
}

async function saveDraft(draft: OutboxDraft): Promise<void> {
  draft.updatedAt = Date.now()
  await tx('readwrite', (store) => store.put(draft))
  emitChanged()
}

export interface SyncResult {
  sent: number
  failed: number
  stillPending: number
}

/** Pure sync-failure classification (unit-tested): 4xx (except 429) =
 * server rejected, keep + surface, no auto-retry loop; 401 = login
 * needed; network/5xx/429/offline-503 = stay pending for next sync. */
export function classifySyncError(status: number | undefined, code: string | undefined):
  { status: OutboxStatus; errorCode: string } {
  if (status === 401 || code === 'UNAUTHORIZED') return { status: 'failed', errorCode: 'LOGIN_NEEDED' }
  if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
    return { status: 'failed', errorCode: 'SERVER_REJECTED' }
  }
  return { status: 'pending', errorCode: code === 'OFFLINE' ? 'OFFLINE' : 'NETWORK' }
}

let syncInFlight: Promise<SyncResult> | null = null

/**
 * Attempt to send every pending/failed draft (oldest first).
 * Safe to call repeatedly: concurrent calls share one run, and the
 * idempotency key makes re-sends safe server-side.
 */
export function syncOutbox(): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight
  syncInFlight = (async (): Promise<SyncResult> => {
    const result: SyncResult = { sent: 0, failed: 0, stillPending: 0 }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      result.stillPending = (await listDrafts()).length
      return result
    }
    const drafts = await listDrafts()
    for (const draft of drafts) {
      // Online-payment orders must be placed live so payment stays safe.
      if (
        draft.kind === 'order-draft' &&
        (draft.payload as OrderDraftPayload).paymentMethod &&
        (draft.payload as OrderDraftPayload).paymentMethod !== 'COD'
      ) {
        if (draft.status !== 'failed' || draft.lastErrorCode !== 'ONLINE_PAYMENT') {
          draft.status = 'failed'
          draft.lastErrorCode = 'ONLINE_PAYMENT'
          draft.lastError = 'Online-payment order — please place it again while online.'
          await saveDraft(draft)
        }
        result.failed += 1
        continue
      }

      draft.status = 'syncing'
      draft.attempts += 1
      await saveDraft(draft)
      try {
        if (draft.kind === 'medicine-request') {
          await api.post('/medicine-requests', { ...draft.payload, idempotencyKey: draft.idempotencyKey })
        } else {
          await api.post('/orders/create', { ...draft.payload, idempotencyKey: draft.idempotencyKey })
        }
        // Server accepted (or already had it via idempotency key): done.
        await tx('readwrite', (store) => store.delete(draft.id))
        emitChanged()
        result.sent += 1
      } catch (e: any) {
        draft.lastError = e?.message || 'Could not send.'
        const classified = classifySyncError(e?.status, e?.code)
        draft.status = classified.status
        draft.lastErrorCode = classified.errorCode
        if (classified.status === 'failed') result.failed += 1
        else result.stillPending += 1
        await saveDraft(draft)
      }
    }
    return result
  })().finally(() => {
    syncInFlight = null
  })
  return syncInFlight
}

let autoSyncInstalled = false

/** Register the 'online' listener once (call from a mounted component). */
export function initOutboxAutoSync(): void {
  if (autoSyncInstalled || typeof window === 'undefined') return
  autoSyncInstalled = true
  window.addEventListener('online', () => {
    void syncOutbox()
  })
  // Also try once on startup in case drafts were left from a previous session.
  if (navigator.onLine) void syncOutbox()
}
