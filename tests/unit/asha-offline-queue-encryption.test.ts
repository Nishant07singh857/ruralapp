// ASHA offline queue encryption at rest (audit D-16 / P2 Batch C).
// Real WebCrypto (Node's global subtle) + injected storage/key
// provider: proves ciphertext-only storage, legacy plaintext
// migration, merge, and the fail-safe rules — a decrypt failure or a
// missing key must never delete or overwrite queued PHI, and there is
// no plaintext fallback.
import { describe, expect, it } from 'vitest'
import {
  ASHA_QUEUE_KEY,
  ASHA_QUEUE_KEY_V2,
  QueueDecryptError,
  buildSyncPayload,
  enqueue,
  loadQueue,
  markAttempts,
  queueCount,
  removeFromQueue,
  saveQueue,
  type QueueStorage,
} from '@/components/app/asha/offline-queue'
import type { DeviceKeyProvider } from '@/lib/offline/queue-crypto'

function memoryStorage(): QueueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v) },
    removeItem: (k) => { map.delete(k) },
  }
}

function freshKey(): DeviceKeyProvider {
  let key: Promise<CryptoKey> | null = null
  return () => {
    key ??= crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    return key
  }
}

const visit = { clientId: 'v1', memberId: 'member-secret-1', systolic: 150, note: 'PHI-NOTE' }

describe('ASHA queue encryption at rest', () => {
  it('stores only ciphertext: no PHI, no legacy key, count readable', async () => {
    const storage = memoryStorage()
    const opts = { keyProvider: freshKey() }
    await enqueue('visit', visit, storage, opts)
    await enqueue('referral', { clientId: 'r1', memberId: 'member-secret-1', urgency: 'RED' }, storage, opts)

    const raw = storage.getItem(ASHA_QUEUE_KEY_V2)
    expect(raw).toBeTruthy()
    expect(storage.getItem(ASHA_QUEUE_KEY)).toBeNull()
    for (const phi of ['member-secret-1', 'PHI-NOTE', 'systolic', 'urgency']) {
      expect(raw).not.toContain(phi)
    }
    const envelope = JSON.parse(raw as string)
    expect(envelope).toMatchObject({ v: 2, alg: 'AES-GCM', count: 2 })
    expect(queueCount(storage)).toBe(2)

    const items = await loadQueue(storage, opts)
    expect(items).toHaveLength(2)
    expect(buildSyncPayload(items).visits[0]).toMatchObject({ clientId: 'v1', systolic: 150 })
  })

  it('fresh IV per write: re-saving the same items changes the envelope', async () => {
    const storage = memoryStorage()
    const opts = { keyProvider: freshKey() }
    await enqueue('visit', visit, storage, opts)
    const first = JSON.parse(storage.getItem(ASHA_QUEUE_KEY_V2) as string)
    await saveQueue(await loadQueue(storage, opts), storage, opts)
    const second = JSON.parse(storage.getItem(ASHA_QUEUE_KEY_V2) as string)
    expect(second.iv).not.toBe(first.iv)
    expect(second.ct).not.toBe(first.ct)
  })

  it('dedupe, markAttempts and remove still work over the encrypted queue', async () => {
    const storage = memoryStorage()
    const opts = { keyProvider: freshKey() }
    await enqueue('visit', visit, storage, opts)
    await enqueue('visit', { ...visit, systolic: 160 }, storage, opts)
    expect(queueCount(storage)).toBe(1)
    await markAttempts(['v1'], storage, opts)
    const [item] = await loadQueue(storage, opts)
    expect(item.attempts).toBe(1)
    expect(item.payload.systolic).toBe(160)
    await removeFromQueue(['v1'], storage, opts)
    expect(queueCount(storage)).toBe(0)
    expect(storage.getItem(ASHA_QUEUE_KEY_V2)).toBeNull()
  })

  it('migrates a legacy plaintext queue: items kept, plaintext removed', async () => {
    const storage = memoryStorage()
    const opts = { keyProvider: freshKey() }
    storage.setItem(ASHA_QUEUE_KEY, JSON.stringify([
      { clientId: 'old1', kind: 'visit', payload: { clientId: 'old1', memberId: 'member-secret-9' }, queuedAt: 1, attempts: 2 },
    ]))
    expect(queueCount(storage)).toBe(1)
    const items = await loadQueue(storage, opts)
    expect(items).toHaveLength(1)
    expect(items[0].attempts).toBe(2)
    expect(storage.getItem(ASHA_QUEUE_KEY)).toBeNull()
    // Long sentinel: a 2-char one ('m9') occurs in random base64
    // IV/ciphertext by chance and flaked this assertion (~1 in 5).
    expect(storage.getItem(ASHA_QUEUE_KEY_V2)).not.toContain('member-secret-9')
    // Second load reads the envelope, not the (gone) plaintext.
    expect(await loadQueue(storage, opts)).toHaveLength(1)
  })

  it('migration failure keeps plaintext and still returns items (no data loss)', async () => {
    const storage = memoryStorage()
    const legacy = JSON.stringify([
      { clientId: 'old1', kind: 'referral', payload: { clientId: 'old1' }, queuedAt: 1, attempts: 0 },
    ])
    storage.setItem(ASHA_QUEUE_KEY, legacy)
    const broken = { keyProvider: () => Promise.reject(new Error('no idb')) }
    const items = await loadQueue(storage, broken)
    expect(items).toHaveLength(1)
    expect(storage.getItem(ASHA_QUEUE_KEY)).toBe(legacy)
    expect(storage.getItem(ASHA_QUEUE_KEY_V2)).toBeNull()
  })

  it('both keys present: merges by clientId, v2 wins, plaintext removed', async () => {
    const storage = memoryStorage()
    const opts = { keyProvider: freshKey() }
    await enqueue('visit', { clientId: 'a', systolic: 111 }, storage, opts)
    storage.setItem(ASHA_QUEUE_KEY, JSON.stringify([
      { clientId: 'a', kind: 'visit', payload: { clientId: 'a', systolic: 999 }, queuedAt: 1, attempts: 0 },
      { clientId: 'b', kind: 'referral', payload: { clientId: 'b' }, queuedAt: 1, attempts: 0 },
    ]))
    const items = await loadQueue(storage, opts)
    expect(items.map((q) => q.clientId).sort()).toEqual(['a', 'b'])
    expect(items.find((q) => q.clientId === 'a')?.payload.systolic).toBe(111)
    expect(storage.getItem(ASHA_QUEUE_KEY)).toBeNull()
    expect(queueCount(storage)).toBe(2)
  })

  it('undecryptable envelope: load throws, envelope untouched, enqueue cannot clobber', async () => {
    const storage = memoryStorage()
    await enqueue('visit', visit, storage, { keyProvider: freshKey() })
    const rawBefore = storage.getItem(ASHA_QUEUE_KEY_V2)
    const wrongKey = { keyProvider: freshKey() }

    await expect(loadQueue(storage, wrongKey)).rejects.toBeInstanceOf(QueueDecryptError)
    await expect(enqueue('visit', { clientId: 'v2' }, storage, wrongKey)).rejects.toBeInstanceOf(QueueDecryptError)
    expect(storage.getItem(ASHA_QUEUE_KEY_V2)).toBe(rawBefore)
    // Banner count still honest without the key.
    expect(queueCount(storage)).toBe(1)
  })

  it('tampered ciphertext fails GCM auth and is kept, not deleted', async () => {
    const storage = memoryStorage()
    const opts = { keyProvider: freshKey() }
    await enqueue('visit', visit, storage, opts)
    const envelope = JSON.parse(storage.getItem(ASHA_QUEUE_KEY_V2) as string)
    envelope.ct = envelope.ct.slice(0, -4) + 'AAAA'
    storage.setItem(ASHA_QUEUE_KEY_V2, JSON.stringify(envelope))
    await expect(loadQueue(storage, opts)).rejects.toBeInstanceOf(QueueDecryptError)
    expect(storage.getItem(ASHA_QUEUE_KEY_V2)).toContain(envelope.ct)
  })

  it('no crypto => enqueue fails honestly, never writes plaintext', async () => {
    const storage = memoryStorage()
    const broken = { keyProvider: () => Promise.reject(new Error('no webcrypto')) }
    await expect(enqueue('visit', visit, storage, broken)).rejects.toThrow('QUEUE_SAVE_FAILED')
    expect(storage.map.size).toBe(0)
  })

  it('corrupt legacy storage reads as an empty queue, never a crash', async () => {
    const storage = memoryStorage()
    storage.setItem(ASHA_QUEUE_KEY, '{not json')
    expect(await loadQueue(storage, { keyProvider: freshKey() })).toEqual([])
    expect(queueCount(storage)).toBe(0)
  })
})
