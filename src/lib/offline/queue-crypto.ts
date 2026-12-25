'use client'

/**
 * Device-key encryption for offline queues that hold PHI (audit D-16:
 * the ASHA visit/referral queue sat as plaintext JSON in localStorage).
 *
 * Design:
 *  - AES-GCM-256 via WebCrypto, fresh random 96-bit IV per write.
 *  - The device key is generated non-extractable and stored as a
 *    CryptoKey object in IndexedDB (structured clone). It never enters
 *    localStorage, so reading localStorage alone yields only ciphertext.
 *    Threat model honesty: this stops casual/storage-dump disclosure of
 *    queued PHI; it does NOT stop code running in the page origin (XSS
 *    could ask WebCrypto to decrypt) — same limit every client-side
 *    at-rest scheme without a user passphrase.
 *  - Fail-closed: if WebCrypto or IndexedDB is unavailable we throw
 *    QueueCryptoUnavailable instead of silently writing plaintext PHI.
 *    Callers must surface that (the ASHA UI shows an error, never a
 *    false "saved offline").
 *  - Key creation is get-or-put inside one readwrite transaction, so
 *    two tabs racing on first use converge on the first stored key.
 */

export class QueueCryptoUnavailable extends Error {
  readonly code = 'QUEUE_CRYPTO_UNAVAILABLE'
  constructor(message = 'Secure offline storage is not available on this device/browser.') {
    super(message)
    this.name = 'QueueCryptoUnavailable'
  }
}

export interface EncryptedEnvelope {
  v: 2
  alg: 'AES-GCM'
  /** base64, 12 bytes, fresh per write */
  iv: string
  /** base64 ciphertext (includes the GCM auth tag) */
  ct: string
  /** Item count, plaintext metadata so a banner can show "n pending"
   *  without decrypting. Count only — no PHI. */
  count: number
}

export type DeviceKeyProvider = () => Promise<CryptoKey>

const KEY_DB_NAME = 'swasth-device-keys'
const KEY_STORE = 'keys'

function subtle(): SubtleCrypto {
  const c = typeof crypto !== 'undefined' ? crypto : undefined
  if (!c?.subtle || typeof c.getRandomValues !== 'function') {
    throw new QueueCryptoUnavailable()
  }
  return c.subtle
}

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return bytes
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new QueueCryptoUnavailable())
      return
    }
    const req = indexedDB.open(KEY_DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(KEY_STORE)) {
        req.result.createObjectStore(KEY_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new QueueCryptoUnavailable())
    req.onblocked = () => reject(new QueueCryptoUnavailable())
  })
}

/**
 * Default device-key provider: get-or-create the non-extractable
 * AES-GCM key for `keyId` in IndexedDB. The candidate key is generated
 * BEFORE the transaction (awaiting WebCrypto inside an IDB transaction
 * would let it auto-commit); the transaction then stores it only if no
 * key exists yet and returns whichever key won.
 */
export function indexedDbDeviceKey(keyId: string): DeviceKeyProvider {
  let cached: Promise<CryptoKey> | null = null
  return () => {
    cached ??= (async () => {
      const candidate = await subtle().generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // non-extractable: raw key material never leaves WebCrypto
        ['encrypt', 'decrypt'],
      )
      const db = await openKeyDb()
      try {
        return await new Promise<CryptoKey>((resolve, reject) => {
          const tx = db.transaction(KEY_STORE, 'readwrite')
          const store = tx.objectStore(KEY_STORE)
          const getReq = store.get(keyId)
          getReq.onsuccess = () => {
            const existing = getReq.result as CryptoKey | undefined
            if (existing) {
              resolve(existing)
              return
            }
            const putReq = store.put(candidate, keyId)
            putReq.onsuccess = () => resolve(candidate)
            putReq.onerror = () => reject(new QueueCryptoUnavailable())
          }
          getReq.onerror = () => reject(new QueueCryptoUnavailable())
          tx.onerror = () => reject(new QueueCryptoUnavailable())
        })
      } finally {
        db.close()
      }
    })()
    // A failed attempt (e.g. IDB briefly blocked) must not poison the
    // provider for the rest of the session.
    cached.catch(() => { cached = null })
    return cached
  }
}

export async function encryptJson(
  key: CryptoKey,
  value: unknown,
  count: number,
): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new TextEncoder().encode(JSON.stringify(value))
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return { v: 2, alg: 'AES-GCM', iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)), count }
}

/** Throws on tamper/wrong key (GCM auth) — callers must not delete the
 *  envelope on failure; the data may still be recoverable. */
export async function decryptJson<T>(key: CryptoKey, envelope: EncryptedEnvelope): Promise<T> {
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: fromBase64(envelope.iv) },
    key,
    fromBase64(envelope.ct),
  )
  return JSON.parse(new TextDecoder().decode(pt)) as T
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false
  const e = value as Partial<EncryptedEnvelope>
  return e.v === 2 && e.alg === 'AES-GCM' && typeof e.iv === 'string' && typeof e.ct === 'string'
}
