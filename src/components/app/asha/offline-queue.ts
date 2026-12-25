// ASHA offline queue (plan §4: gaon me network bharosemand nahi).
//
// Visit / referral submit fail ho (offline ya server 5xx) to item yahan
// clientId ke saath rukta hai; network aate hi ek
// POST /api/v1/asha/sync {visits, referrals} se bhejta hai. clientId hi
// idempotency key hai — dobara sync par server duplicate na banaye.
//
// Encryption at rest (audit D-16): payloads are visit/referral PHI, so
// the queue is AES-GCM encrypted with a non-extractable device key in
// IndexedDB (src/lib/offline/queue-crypto.ts); localStorage holds only
// the ciphertext envelope under ASHA_QUEUE_KEY_V2. WebCrypto is async,
// so load/save/enqueue are async — callers must await and must not
// claim "saved offline" before the promise resolves.
//
// Fail-safe rules (data loss is worse than a stuck queue):
//  - Legacy plaintext queue (v1 key, pre-encryption builds) is migrated
//    on first load: encrypted envelope written + verified by the write
//    succeeding, only then is the plaintext removed. If migration
//    fails, the plaintext stays and items are still returned.
//  - If both keys exist (interrupted migration / old build wrote v1),
//    items merge by clientId, v2 winning, then v1 is removed.
//  - A v2 envelope that cannot be decrypted (key lost, tamper) makes
//    loadQueue throw QueueDecryptError and is NEVER deleted or
//    overwritten by load/enqueue paths — enqueue loads first, so it
//    cannot clobber an undecryptable queue. saveQueue([]) is the one
//    explicit clear and is only reached after a successful load.
//  - No WebCrypto/IndexedDB => save fails (false / QUEUE_SAVE_FAILED);
//    we never fall back to plaintext PHI.
//
// Shared-phone user binding: har item enqueue par owner userId se bandha
// jata hai. Logout par queue delete NAHI hoti (unsynced visit/referral
// clinical data hai; wahi ASHA dobara login kare to sync ho jana
// chahiye), par sync/count sirf current owner ke item par hota hai —
// dusri ASHA/patient usi phone par na item dekh sakti hai, na apne
// account se sync kar sakti hai. Binding se pehle ke legacy item
// (ownerUserId nahi) inert hain: kisi account se sync nahi honge,
// kyunki shared device par ownership sabit nahi ho sakta; queue me
// bane rehte hain, delete nahi hote.
//
// Pure-ish: storage + key provider injectable hai taaki unit test bina
// browser chale (tests/unit/asha-offline-queue-encryption.test.ts).
// Sync ka asal network call asha-api.ts me hai; ye file sirf queue ki
// sachchai rakhti hai.

import {
  decryptJson,
  encryptJson,
  indexedDbDeviceKey,
  isEncryptedEnvelope,
  type DeviceKeyProvider,
} from '@/lib/offline/queue-crypto'

export type QueuedKind = 'visit' | 'referral'

export interface QueuedItem {
  clientId: string
  kind: QueuedKind
  /** Owner binding (shared phone): only this ASHA may sync/count it. */
  ownerUserId?: string | null
  /** Exact API payload, clientId samet. */
  payload: Record<string, unknown>
  queuedAt: number
  attempts: number
}

export interface QueueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface QueueOptions {
  keyProvider?: DeviceKeyProvider
  /** Explicit owner (tests / callers that already know the session). */
  ownerUserId?: string | null
}

/** Pure owner check (unit-tested): unbound legacy items match nobody. */
export function queueItemVisibleTo(
  item: Pick<QueuedItem, 'ownerUserId'>,
  userId: string | null | undefined,
): boolean {
  return Boolean(userId) && item.ownerUserId === userId
}

export function filterQueueForUser<T extends Pick<QueuedItem, 'ownerUserId'>>(
  items: readonly T[],
  userId: string | null | undefined,
): T[] {
  return items.filter((q) => queueItemVisibleTo(q, userId))
}

/** Current session userId, or null when logged out / unavailable. */
export async function currentQueueOwnerUserId(): Promise<string | null> {
  try {
    const { useAppStore } = await import('@/store/app-store')
    return useAppStore.getState().session?.userId ?? null
  } catch {
    return null
  }
}

/** Legacy plaintext key (pre-encryption). Read only for migration. */
export const ASHA_QUEUE_KEY = 'swasth-asha-offline-queue-v1'
/** Encrypted envelope key. */
export const ASHA_QUEUE_KEY_V2 = 'swasth-asha-offline-queue-v2'

export class QueueDecryptError extends Error {
  readonly code = 'ASHA_QUEUE_DECRYPT_FAILED'
  constructor() {
    super('Offline queue could not be decrypted on this device. Queued items were kept, not deleted.')
    this.name = 'QueueDecryptError'
  }
}

function defaultStorage(): QueueStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

const defaultKeyProvider = indexedDbDeviceKey('asha-queue-v2')

function keyProviderOf(opts?: QueueOptions): DeviceKeyProvider {
  return opts?.keyProvider ?? defaultKeyProvider
}

export function newClientId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch { /* fall through */ }
  return `asha-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function validItems(parsed: unknown): QueuedItem[] {
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (item): item is QueuedItem =>
      !!item && typeof item === 'object' &&
      typeof (item as QueuedItem).clientId === 'string' &&
      ((item as QueuedItem).kind === 'visit' || (item as QueuedItem).kind === 'referral') &&
      typeof (item as QueuedItem).payload === 'object' &&
      (item as QueuedItem).payload !== null,
  )
}

/** Legacy plaintext items, or null when no legacy key exists. Corrupt
 *  legacy JSON reads as [] (pre-existing behaviour; nothing readable
 *  to migrate, and we do not delete it here). */
function loadLegacy(storage: QueueStorage): QueuedItem[] | null {
  const raw = storage.getItem(ASHA_QUEUE_KEY)
  if (!raw) return null
  try {
    return validItems(JSON.parse(raw) as unknown)
  } catch {
    return []
  }
}

export async function loadQueue(
  storage: QueueStorage | null = defaultStorage(),
  opts?: QueueOptions,
): Promise<QueuedItem[]> {
  if (!storage) return []
  const rawV2 = storage.getItem(ASHA_QUEUE_KEY_V2)
  const legacy = loadLegacy(storage)

  if (!rawV2) {
    if (!legacy || legacy.length === 0) return legacy ?? []
    // Migration: encrypt first; saveQueue removes the plaintext only
    // after the envelope write succeeds. Failure keeps v1 intact and
    // still returns the items so sync can proceed.
    await saveQueue(legacy, storage, opts)
    return legacy
  }

  let items: QueuedItem[]
  try {
    const envelope = JSON.parse(rawV2) as unknown
    if (!isEncryptedEnvelope(envelope)) throw new Error('bad envelope')
    const key = await keyProviderOf(opts)()
    items = validItems(await decryptJson<unknown>(key, envelope))
  } catch {
    // Never delete/overwrite what we cannot read.
    throw new QueueDecryptError()
  }

  if (legacy && legacy.length > 0) {
    const known = new Set(items.map((q) => q.clientId))
    const merged = [...items, ...legacy.filter((q) => !known.has(q.clientId))]
    // Persist merged queue; on success this also removes plaintext v1.
    // On failure both copies remain and merged items are still usable.
    if (await saveQueue(merged, storage, opts)) return merged
    return merged
  }
  if (legacy !== null) {
    // Empty/corrupt legacy leftover next to a healthy v2: plaintext
    // key must not linger once v2 is the truth.
    try { storage.removeItem(ASHA_QUEUE_KEY) } catch { /* ignore */ }
  }
  return items
}

export async function saveQueue(
  items: QueuedItem[],
  storage: QueueStorage | null = defaultStorage(),
  opts?: QueueOptions,
): Promise<boolean> {
  if (!storage) return false
  try {
    if (items.length === 0) {
      storage.removeItem(ASHA_QUEUE_KEY_V2)
      storage.removeItem(ASHA_QUEUE_KEY)
      return true
    }
    const key = await keyProviderOf(opts)()
    const envelope = await encryptJson(key, items, items.length)
    storage.setItem(ASHA_QUEUE_KEY_V2, JSON.stringify(envelope))
    // Plaintext copy goes only after the encrypted write landed.
    storage.removeItem(ASHA_QUEUE_KEY)
    return true
  } catch {
    return false
  }
}

/**
 * Queue me daalo. Wahi clientId dobara aaye to purana item badal jata hai
 * (duplicate nahi banta) — retry par yahi suraksha hai.
 */
export async function enqueue(
  kind: QueuedKind,
  payload: Record<string, unknown>,
  storage: QueueStorage | null = defaultStorage(),
  opts?: QueueOptions,
): Promise<QueuedItem> {
  const clientId = typeof payload.clientId === 'string' && payload.clientId
    ? payload.clientId
    : newClientId()
  const item: QueuedItem = {
    clientId,
    kind,
    ownerUserId: opts?.ownerUserId !== undefined ? opts.ownerUserId : await currentQueueOwnerUserId(),
    payload: { ...payload, clientId },
    queuedAt: Date.now(),
    attempts: 0,
  }
  // Load first: an undecryptable existing queue throws here instead of
  // being overwritten (and lost) by this enqueue.
  const items = (await loadQueue(storage, opts)).filter((q) => q.clientId !== clientId)
  items.push(item)
  // Save fail = data gaya; jhootha "offline save ho gaya" kabhi nahi.
  if (!(await saveQueue(items, storage, opts))) throw new Error('QUEUE_SAVE_FAILED')
  notifyQueueChanged()
  return item
}

export async function removeFromQueue(
  clientIds: readonly string[],
  storage: QueueStorage | null = defaultStorage(),
  opts?: QueueOptions,
): Promise<QueuedItem[]> {
  const drop = new Set(clientIds)
  const items = (await loadQueue(storage, opts)).filter((q) => !drop.has(q.clientId))
  await saveQueue(items, storage, opts)
  notifyQueueChanged()
  return items
}

export async function markAttempts(
  clientIds: readonly string[],
  storage: QueueStorage | null = defaultStorage(),
  opts?: QueueOptions,
): Promise<void> {
  const bump = new Set(clientIds)
  const items = (await loadQueue(storage, opts)).map((q) =>
    bump.has(q.clientId) ? { ...q, attempts: q.attempts + 1 } : q,
  )
  await saveQueue(items, storage, opts)
}

/**
 * Pending count without decrypting: the v2 envelope carries a plaintext
 * count (metadata only, no PHI); legacy queues count their array.
 * Corrupt storage counts 0 — loadQueue is the path that surfaces
 * decrypt failure honestly.
 */
export function queueCount(storage: QueueStorage | null = defaultStorage()): number {
  if (!storage) return 0
  try {
    const rawV2 = storage.getItem(ASHA_QUEUE_KEY_V2)
    if (rawV2) {
      const envelope = JSON.parse(rawV2) as { count?: unknown }
      return typeof envelope.count === 'number' && envelope.count > 0 ? envelope.count : 0
    }
    return loadLegacy(storage)?.length ?? 0
  } catch {
    return 0
  }
}

/** POST /api/v1/asha/sync ka body: {visits: [...], referrals: [...]}. */
export function buildSyncPayload(items: readonly QueuedItem[]): {
  visits: Record<string, unknown>[]
  referrals: Record<string, unknown>[]
} {
  return {
    visits: items.filter((q) => q.kind === 'visit').map((q) => q.payload),
    referrals: items.filter((q) => q.kind === 'referral').map((q) => q.payload),
  }
}

/**
 * Kaunsi galti par queue karein: network gayab ya server 5xx — haan.
 * 4xx (galat data / permission) queue karne se kabhi sync nahi hoga;
 * wo galti ASHA ko turant dikhani hai.
 */
export function isQueueableError(error: unknown): boolean {
  const e = error as { code?: string; status?: number } | null
  if (!e) return false
  if (e.code === 'NETWORK_ERROR') return true
  if (typeof e.status === 'number') return e.status >= 500
  return false
}

// Banner ko turant khabar mile jab queue badle (usi tab me).
export const ASHA_QUEUE_EVENT = 'swasth:asha-queue-changed'

export function notifyQueueChanged(): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(ASHA_QUEUE_EVENT))
  } catch { /* ignore */ }
}
