// ASHA offline queue (plan §4: gaon me network bharosemand nahi).
//
// Visit / referral submit fail ho (offline ya server 5xx) to item yahan
// localStorage me clientId ke saath rukta hai; network aate hi ek
// POST /api/v1/asha/sync {visits, referrals} se bhejta hai. clientId hi
// idempotency key hai — dobara sync par server duplicate na banaye.
//
// Pure-ish: storage injectable hai taaki unit test bina browser chale
// (tests/unit/asha-panel.test.ts). Sync ka asal network call asha-api.ts
// me hai; ye file sirf queue ki sachchai rakhti hai.

export type QueuedKind = 'visit' | 'referral'

export interface QueuedItem {
  clientId: string
  kind: QueuedKind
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

export const ASHA_QUEUE_KEY = 'swasth-asha-offline-queue-v1'

function defaultStorage(): QueueStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function newClientId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch { /* fall through */ }
  return `asha-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function loadQueue(storage: QueueStorage | null = defaultStorage()): QueuedItem[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(ASHA_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is QueuedItem =>
        !!item && typeof item === 'object' &&
        typeof (item as QueuedItem).clientId === 'string' &&
        ((item as QueuedItem).kind === 'visit' || (item as QueuedItem).kind === 'referral') &&
        typeof (item as QueuedItem).payload === 'object' &&
        (item as QueuedItem).payload !== null,
    )
  } catch {
    return []
  }
}

export function saveQueue(items: QueuedItem[], storage: QueueStorage | null = defaultStorage()): boolean {
  if (!storage) return false
  try {
    if (items.length === 0) storage.removeItem(ASHA_QUEUE_KEY)
    else storage.setItem(ASHA_QUEUE_KEY, JSON.stringify(items))
    return true
  } catch {
    return false
  }
}

/**
 * Queue me daalo. Wahi clientId dobara aaye to purana item badal jata hai
 * (duplicate nahi banta) — retry par yahi suraksha hai.
 */
export function enqueue(
  kind: QueuedKind,
  payload: Record<string, unknown>,
  storage: QueueStorage | null = defaultStorage(),
): QueuedItem {
  const clientId = typeof payload.clientId === 'string' && payload.clientId
    ? payload.clientId
    : newClientId()
  const item: QueuedItem = {
    clientId,
    kind,
    payload: { ...payload, clientId },
    queuedAt: Date.now(),
    attempts: 0,
  }
  const items = loadQueue(storage).filter((q) => q.clientId !== clientId)
  items.push(item)
  // Save fail = data gaya; jhootha "offline save ho gaya" kabhi nahi.
  if (!saveQueue(items, storage)) throw new Error('QUEUE_SAVE_FAILED')
  notifyQueueChanged()
  return item
}

export function removeFromQueue(
  clientIds: readonly string[],
  storage: QueueStorage | null = defaultStorage(),
): QueuedItem[] {
  const drop = new Set(clientIds)
  const items = loadQueue(storage).filter((q) => !drop.has(q.clientId))
  saveQueue(items, storage)
  notifyQueueChanged()
  return items
}

export function markAttempts(
  clientIds: readonly string[],
  storage: QueueStorage | null = defaultStorage(),
): void {
  const bump = new Set(clientIds)
  const items = loadQueue(storage).map((q) =>
    bump.has(q.clientId) ? { ...q, attempts: q.attempts + 1 } : q,
  )
  saveQueue(items, storage)
}

export function queueCount(storage: QueueStorage | null = defaultStorage()): number {
  return loadQueue(storage).length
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
