// Admin MFA: TOTP (RFC 6238 / HOTP RFC 4226) with node:crypto only —
// no new dependencies (180-day Partition D).
//
// Storage contract (proposed UserMfa model, see parts/D/schema-proposal.txt):
//   * The TOTP secret is NEVER stored in plaintext. It is encrypted with
//     AES-256-GCM under MFA_ENCRYPTION_KEY (32 bytes, base64 or hex).
//     Fail-closed: without a valid key, enrollment/verification refuse —
//     there is no plaintext or dev-key fallback in any environment.
//   * Recovery codes are shown once and stored only as SHA-256 hashes;
//     each code is single-use (consumed hash is removed by the caller).
//
// Enforcement contract: ADMIN_MFA_REQUIRED=true forces MFA; production defaults ON (fail-closed), explicit =false opts out,
// so landing this code cannot lock any existing admin out of login.
// When the operator flips it on (after admins have enrolled), sensitive
// admin actions call requireAdminMfa() and fail closed. Login itself is
// NOT changed by this partition — the integrator adds the step-up check
// at login / sensitive-action time per parts/D/notes.md.

import crypto from 'crypto'

export const TOTP_PERIOD_SEC = 30
export const TOTP_DIGITS = 6
export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const

// ---------- Base32 (RFC 4648, no padding — authenticator-app standard) ----------

const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const ch of clean) {
    const idx = B32_ALPHABET.indexOf(ch)
    if (idx === -1) throw new Error('invalid base32 character')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

// ---------- HOTP / TOTP ----------

/** RFC 4226 HOTP. `secret` is raw bytes. */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const mac = crypto.createHmac('sha1', secret).update(msg).digest()
  const offset = mac[mac.length - 1] & 0x0f
  const binary =
    ((mac[offset] & 0x7f) << 24) |
    ((mac[offset + 1] & 0xff) << 16) |
    ((mac[offset + 2] & 0xff) << 8) |
    (mac[offset + 3] & 0xff)
  return String(binary % 10 ** digits).padStart(digits, '0')
}

/** RFC 6238 TOTP at a given epoch-ms (defaults to now). */
export function totp(secret: Buffer, atMs: number = Date.now(), digits = TOTP_DIGITS): string {
  return hotp(secret, Math.floor(atMs / 1000 / TOTP_PERIOD_SEC), digits)
}

/**
 * Verify a user-supplied code with ±1 step clock-skew window.
 * Constant-time comparison; malformed codes fail closed.
 * Returns the matched counter (for replay protection: caller should
 * reject counters <= lastUsedCounter) or null.
 */
export function verifyTotp(
  secret: Buffer,
  code: string,
  atMs: number = Date.now(),
  window = 1,
): number | null {
  const clean = String(code ?? '').replace(/\s/g, '')
  if (!/^\d{6}$/.test(clean)) return null
  const counter = Math.floor(atMs / 1000 / TOTP_PERIOD_SEC)
  for (let drift = -window; drift <= window; drift++) {
    const expected = hotp(secret, counter + drift)
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) {
      return counter + drift
    }
  }
  return null
}

export function generateTotpSecret(): { secretBytes: Buffer; secretBase32: string } {
  const secretBytes = crypto.randomBytes(20) // 160-bit, RFC 4226 recommended
  return { secretBytes, secretBase32: base32Encode(secretBytes) }
}

export function otpauthUrl(opts: { secretBase32: string; account: string; issuer?: string }): string {
  const issuer = opts.issuer ?? 'RuralApp Admin'
  const label = encodeURIComponent(`${issuer}:${opts.account}`)
  const params = new URLSearchParams({
    secret: opts.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SEC),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

// ---------- Secret encryption at rest (AES-256-GCM) ----------

export class MfaConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MfaConfigError'
  }
}

/** Parse MFA_ENCRYPTION_KEY: 64-char hex or base64 of exactly 32 bytes. */
export function parseMfaKey(raw: string | undefined): Buffer {
  if (!raw || !raw.trim()) {
    throw new MfaConfigError(
      'MFA_ENCRYPTION_KEY is not set; refusing to store/verify MFA secrets (fail-closed)',
    )
  }
  const v = raw.trim()
  const buf = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64')
  if (buf.length !== 32) {
    throw new MfaConfigError('MFA_ENCRYPTION_KEY must decode to exactly 32 bytes (hex-64 or base64)')
  }
  return buf
}

/** Returns "v1.<iv b64>.<tag b64>.<ciphertext b64>". */
export function encryptSecret(plaintext: Buffer, key: Buffer): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join('.')
}

export function decryptSecret(stored: string, key: Buffer): Buffer {
  const parts = String(stored ?? '').split('.')
  if (parts.length !== 4 || parts[0] !== 'v1') throw new MfaConfigError('unrecognized MFA secret format')
  const [, ivB64, tagB64, ctB64] = parts
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
  // Throws on tamper/wrong key (GCM auth) — callers fail closed.
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()])
}

// ---------- Recovery codes ----------

export function generateRecoveryCodes(count = 10): { codes: string[]; hashes: string[] } {
  const codes: string[] = []
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase() // 10 hex chars
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`)
  }
  return { codes, hashes: codes.map(hashRecoveryCode) }
}

export function hashRecoveryCode(code: string): string {
  const normalized = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return crypto.createHash('sha256').update(`mfa-recovery:${normalized}`).digest('hex')
}

/**
 * Check a recovery code against stored hashes.
 * Returns remaining hashes (matched one removed = single-use) or null.
 */
export function consumeRecoveryCode(storedHashes: string[], code: string): string[] | null {
  const candidate = Buffer.from(hashRecoveryCode(code))
  for (let i = 0; i < storedHashes.length; i++) {
    const stored = Buffer.from(storedHashes[i])
    if (stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate)) {
      return storedHashes.filter((_, j) => j !== i)
    }
  }
  return null
}

// ---------- Enforcement helper ----------

export function adminMfaRequired(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.ADMIN_MFA_REQUIRED ?? '').trim().toLowerCase()
  if (v === '1' || v === 'true' || v === 'yes') return true
  if (v === '0' || v === 'false' || v === 'no') return false // explicit opt-out
  // Fail-closed default (final-audit P1): production requires admin MFA
  // unless the operator explicitly opts out above (documented in
  // .env.example — only until admins are enrolled, then remove the
  // opt-out). Development/test stay usable without enrollment.
  return env.NODE_ENV === 'production'
}

export interface MfaSessionLike {
  role: string
  /** Epoch seconds when MFA was last verified in this session (integrator
   *  stamps this claim after a successful step-up; see notes.md). */
  mfaAt?: number
}

export type MfaDecision =
  | { ok: true; reason: 'not_admin' | 'not_required' | 'verified' }
  | { ok: false; reason: 'mfa_required' | 'mfa_stale'; code: 'MFA_REQUIRED' | 'MFA_STALE' }

/**
 * Gate for sensitive ADMIN/SUPER_ADMIN actions. Pure and fail-closed:
 * when ADMIN_MFA_REQUIRED is on, an admin session without a fresh
 * mfaAt claim is rejected. When off (default), always ok — enrollment
 * can roll out before enforcement.
 */
export function requireAdminMfa(
  session: MfaSessionLike | null | undefined,
  opts: { env?: Record<string, string | undefined>; maxAgeSec?: number; nowSec?: number } = {},
): MfaDecision {
  if (!session || !(ADMIN_ROLES as readonly string[]).includes(session.role)) {
    return { ok: true, reason: 'not_admin' } // role check itself is requireRole's job
  }
  if (!adminMfaRequired(opts.env)) return { ok: true, reason: 'not_required' }
  if (!session.mfaAt || !Number.isFinite(session.mfaAt)) {
    return { ok: false, reason: 'mfa_required', code: 'MFA_REQUIRED' }
  }
  const maxAgeSec = opts.maxAgeSec ?? 12 * 60 * 60
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000)
  if (nowSec - session.mfaAt > maxAgeSec || session.mfaAt > nowSec + 60) {
    return { ok: false, reason: 'mfa_stale', code: 'MFA_STALE' }
  }
  return { ok: true, reason: 'verified' }
}
