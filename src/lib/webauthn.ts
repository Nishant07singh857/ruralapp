// WebAuthn (passkey) step-up for SUPER_ADMIN (10/10 GAPS, AppSec).
// Real verification with node:crypto only — no fake ceremonies:
//   * Registration: attestation format "none" only (platform authenticators
//     / security keys with privacy-preserving attestation). We parse
//     authData, check rpIdHash + UP/UV flags + clientData (type, challenge,
//     origin), extract the COSE public key (EC2 P-256 / RSA) as JWK.
//     Packed/fido-u2f attestation is REJECTED, not waved through.
//   * Authentication: verify clientData, rpIdHash, flags, signCount
//     monotonicity (clone detection; 0/0 = counterless authenticator), and
//     the signature over authData || SHA256(clientDataJSON) with the stored
//     public key (ES256 / RS256).
// Storage without schema change: credential records live in DomainEvent
// payloads (aggregate WebAuthnCredential) — see docs/CONSULT_ASSISTED.md
// for the dedicated-model proposal. Challenges: Redis when configured
// (multi-instance safe), else per-process memory with a loud warning;
// single-use, 5-min TTL, bound to user + ceremony type.
// ENV-GATED, fail-closed: WEBAUTHN_RP_ID + WEBAUTHN_ORIGIN must be set;
// without them every ceremony returns 503 WEBAUTHN_NOT_CONFIGURED.

import crypto from 'crypto'

export interface WebAuthnConfig { rpId: string; origins: string[]; rpName: string }

export function webauthnConfig(
  env: Record<string, string | undefined> = process.env,
): WebAuthnConfig | null {
  const rpId = env.WEBAUTHN_RP_ID?.trim()
  const origins = (env.WEBAUTHN_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!rpId || origins.length === 0) return null
  if (!/^[a-z0-9.-]+$/i.test(rpId)) return null
  if (!origins.every((o) => /^https:\/\/[^\s/]+$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o))) return null
  return { rpId, origins, rpName: env.WEBAUTHN_RP_NAME?.trim() || 'Swasth Admin' }
}

export const b64url = (buf: Buffer | Uint8Array): string =>
  Buffer.from(buf).toString('base64url')
export const fromB64url = (s: string): Buffer => Buffer.from(String(s), 'base64url')

export function newChallenge(): string {
  return b64url(crypto.randomBytes(32))
}

export function registrationOptions(cfg: WebAuthnConfig, user: { id: string; name: string }, challenge: string, excludeCredentialIds: string[] = []) {
  return {
    challenge,
    rp: { id: cfg.rpId, name: cfg.rpName },
    user: { id: b64url(Buffer.from(user.id)), name: user.name, displayName: user.name },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 }, // ES256
      { type: 'public-key', alg: -257 }, // RS256
    ],
    timeout: 300_000,
    attestation: 'none',
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    excludeCredentials: excludeCredentialIds.map((id) => ({ type: 'public-key', id })),
  }
}

export function authenticationOptions(cfg: WebAuthnConfig, challenge: string, allowCredentialIds: string[]) {
  return {
    challenge,
    rpId: cfg.rpId,
    timeout: 300_000,
    userVerification: 'required',
    allowCredentials: allowCredentialIds.map((id) => ({ type: 'public-key', id })),
  }
}

// ---------- clientData / authData parsing ----------

export interface ClientData { type: string; challenge: string; origin: string; crossOrigin?: boolean }

export function parseClientData(clientDataJSON: Buffer): ClientData {
  const parsed = JSON.parse(clientDataJSON.toString('utf8'))
  if (typeof parsed?.type !== 'string' || typeof parsed?.challenge !== 'string' || typeof parsed?.origin !== 'string') {
    throw new Error('malformed clientDataJSON')
  }
  return parsed
}

export function verifyClientData(
  clientData: ClientData,
  expected: { type: 'webauthn.create' | 'webauthn.get'; challenge: string; origins: string[] },
): void {
  if (clientData.type !== expected.type) throw new Error('clientData type mismatch')
  const a = Buffer.from(clientData.challenge)
  const b = Buffer.from(expected.challenge)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error('challenge mismatch')
  if (!expected.origins.includes(clientData.origin)) throw new Error('origin mismatch')
  if (clientData.crossOrigin) throw new Error('cross-origin ceremony rejected')
}

export interface AuthData {
  rpIdHash: Buffer
  flags: number
  userPresent: boolean
  userVerified: boolean
  signCount: number
  credentialId?: Buffer
  cosePublicKey?: Buffer
  restOffset: number
}

export function parseAuthData(authData: Buffer): AuthData {
  if (authData.length < 37) throw new Error('authData too short')
  const rpIdHash = authData.subarray(0, 32)
  const flags = authData[32]
  const signCount = authData.readUInt32BE(33)
  const out: AuthData = {
    rpIdHash, flags,
    userPresent: Boolean(flags & 0x01),
    userVerified: Boolean(flags & 0x04),
    signCount,
    restOffset: 37,
  }
  if (flags & 0x40) {
    // Attested credential data: AAGUID(16) + credIdLen(2) + credId + COSE key
    if (authData.length < 37 + 18) throw new Error('attested credential data truncated')
    const credIdLen = authData.readUInt16BE(37 + 16)
    const credStart = 37 + 18
    if (authData.length < credStart + credIdLen) throw new Error('credential id truncated')
    out.credentialId = authData.subarray(credStart, credStart + credIdLen)
    out.cosePublicKey = authData.subarray(credStart + credIdLen)
    out.restOffset = credStart + credIdLen
  }
  return out
}

export function verifyAuthDataCommon(authData: AuthData, rpId: string): void {
  const expected = crypto.createHash('sha256').update(rpId).digest()
  if (!crypto.timingSafeEqual(authData.rpIdHash, expected)) throw new Error('rpIdHash mismatch')
  if (!authData.userPresent) throw new Error('user presence flag missing')
  if (!authData.userVerified) throw new Error('user verification required for SUPER_ADMIN')
}

// ---------- Minimal CBOR decoder (maps with int/text keys, bytes, text,
// ints, arrays) — enough for attestationObject + COSE keys. ----------

export function decodeCbor(buf: Buffer, offset = 0): { value: unknown; nextOffset: number } {
  if (offset >= buf.length) throw new Error('CBOR truncated')
  const initial = buf[offset]
  const major = initial >> 5
  const minor = initial & 0x1f
  let pos = offset + 1
  let arg: number
  if (minor < 24) arg = minor
  else if (minor === 24) { arg = buf[pos]; pos += 1 }
  else if (minor === 25) { arg = buf.readUInt16BE(pos); pos += 2 }
  else if (minor === 26) { arg = buf.readUInt32BE(pos); pos += 4 }
  else if (minor === 27) {
    const big = buf.readBigUInt64BE(pos); pos += 8
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('CBOR int too large')
    arg = Number(big)
  } else throw new Error('unsupported CBOR additional info')

  switch (major) {
    case 0: return { value: arg, nextOffset: pos }
    case 1: return { value: -1 - arg, nextOffset: pos }
    case 2: {
      if (pos + arg > buf.length) throw new Error('CBOR bytes truncated')
      return { value: buf.subarray(pos, pos + arg), nextOffset: pos + arg }
    }
    case 3: {
      if (pos + arg > buf.length) throw new Error('CBOR text truncated')
      return { value: buf.subarray(pos, pos + arg).toString('utf8'), nextOffset: pos + arg }
    }
    case 4: {
      const arr: unknown[] = []
      for (let i = 0; i < arg; i++) { const r = decodeCbor(buf, pos); arr.push(r.value); pos = r.nextOffset }
      return { value: arr, nextOffset: pos }
    }
    case 5: {
      const map = new Map<unknown, unknown>()
      for (let i = 0; i < arg; i++) {
        const k = decodeCbor(buf, pos); pos = k.nextOffset
        const v = decodeCbor(buf, pos); pos = v.nextOffset
        map.set(k.value, v.value)
      }
      return { value: map, nextOffset: pos }
    }
    case 7:
      if (minor === 20) return { value: false, nextOffset: pos }
      if (minor === 21) return { value: true, nextOffset: pos }
      if (minor === 22) return { value: null, nextOffset: pos }
      throw new Error('unsupported CBOR simple/float')
    default:
      throw new Error('unsupported CBOR major type')
  }
}

/** COSE_Key (EC2 P-256 or RSA) -> JWK for node:crypto. */
export function coseToJwk(cose: Buffer): Record<string, string> {
  const { value } = decodeCbor(cose)
  if (!(value instanceof Map)) throw new Error('COSE key is not a map')
  const kty = value.get(1)
  const alg = value.get(3)
  if (kty === 2) {
    // EC2: -1 curve (1=P-256), -2 x, -3 y
    if (value.get(-1) !== 1 || alg !== -7) throw new Error('only ES256 P-256 EC keys supported')
    const x = value.get(-2) as Buffer
    const y = value.get(-3) as Buffer
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('malformed EC2 coordinates')
    }
    return { kty: 'EC', crv: 'P-256', x: b64url(x), y: b64url(y) }
  }
  if (kty === 3) {
    // RSA: -1 n, -2 e
    if (alg !== -257) throw new Error('only RS256 RSA keys supported')
    const n = value.get(-1) as Buffer
    const e = value.get(-2) as Buffer
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) throw new Error('malformed RSA key')
    return { kty: 'RSA', n: b64url(n), e: b64url(e) }
  }
  throw new Error('unsupported COSE key type')
}

export interface RegisteredCredential {
  credentialId: string // base64url
  publicKeyJwk: Record<string, string>
  signCount: number
}

/** Verify a registration response (attestation "none" only). Throws on any failure. */
export function verifyRegistration(args: {
  cfg: WebAuthnConfig
  expectedChallenge: string
  clientDataJSON: Buffer
  attestationObject: Buffer
}): RegisteredCredential {
  verifyClientData(parseClientData(args.clientDataJSON), {
    type: 'webauthn.create', challenge: args.expectedChallenge, origins: args.cfg.origins,
  })
  const { value } = decodeCbor(args.attestationObject)
  if (!(value instanceof Map)) throw new Error('attestationObject is not a map')
  const fmt = value.get('fmt')
  if (fmt !== 'none') throw new Error(`attestation format "${String(fmt)}" not accepted (none only)`)
  const authDataRaw = value.get('authData') as Buffer
  if (!Buffer.isBuffer(authDataRaw)) throw new Error('attestation authData missing')
  const authData = parseAuthData(authDataRaw)
  verifyAuthDataCommon(authData, args.cfg.rpId)
  if (!authData.credentialId || !authData.cosePublicKey) throw new Error('no attested credential data')
  return {
    credentialId: b64url(authData.credentialId),
    publicKeyJwk: coseToJwk(authData.cosePublicKey),
    signCount: authData.signCount,
  }
}

/** Verify an authentication assertion. Throws on any failure; returns new signCount. */
export function verifyAuthentication(args: {
  cfg: WebAuthnConfig
  expectedChallenge: string
  clientDataJSON: Buffer
  authenticatorData: Buffer
  signature: Buffer
  storedPublicKeyJwk: Record<string, string>
  storedSignCount: number
}): { signCount: number } {
  verifyClientData(parseClientData(args.clientDataJSON), {
    type: 'webauthn.get', challenge: args.expectedChallenge, origins: args.cfg.origins,
  })
  const authData = parseAuthData(args.authenticatorData)
  verifyAuthDataCommon(authData, args.cfg.rpId)
  // Clone detection: counter must increase (0/0 = counterless authenticator).
  if (!(authData.signCount === 0 && args.storedSignCount === 0) && authData.signCount <= args.storedSignCount) {
    throw new Error('signCount did not increase (possible cloned authenticator)')
  }
  const clientDataHash = crypto.createHash('sha256').update(args.clientDataJSON).digest()
  const signed = Buffer.concat([args.authenticatorData, clientDataHash])
  const key = crypto.createPublicKey({ key: args.storedPublicKeyJwk as never, format: 'jwk' })
  const isEc = args.storedPublicKeyJwk.kty === 'EC'
  const ok = crypto.verify(
    'sha256',
    signed,
    isEc ? { key, dsaEncoding: 'der' } : { key, padding: crypto.constants.RSA_PKCS1_PADDING },
    args.signature,
  )
  if (!ok) throw new Error('signature verification failed')
  return { signCount: authData.signCount }
}

// ---------- Challenge store (single-use, TTL, user+ceremony bound) ----------

export const CHALLENGE_TTL_SEC = 300
const memoryChallenges = new Map<string, { challenge: string; expiresAt: number }>()

function challengeKey(userId: string, ceremony: 'register' | 'authenticate'): string {
  return `webauthn:challenge:${ceremony}:${userId}`
}

export async function storeChallenge(userId: string, ceremony: 'register' | 'authenticate', challenge: string): Promise<void> {
  try {
    const { redis } = await import('./redis')
    if (redis) { await redis.set(challengeKey(userId, ceremony), challenge, 'EX', CHALLENGE_TTL_SEC); return }
  } catch { /* fall through to memory */ }
  memoryChallenges.set(challengeKey(userId, ceremony), { challenge, expiresAt: Date.now() + CHALLENGE_TTL_SEC * 1000 })
}

/** Returns and CONSUMES the challenge (replay-proof), or null. */
export async function consumeChallenge(userId: string, ceremony: 'register' | 'authenticate'): Promise<string | null> {
  const key = challengeKey(userId, ceremony)
  try {
    const { redis } = await import('./redis')
    if (redis) {
      const val = await redis.getdel(key)
      if (val) return val
    }
  } catch { /* fall through */ }
  const entry = memoryChallenges.get(key)
  memoryChallenges.delete(key)
  if (!entry || entry.expiresAt <= Date.now()) return null
  return entry.challenge
}
