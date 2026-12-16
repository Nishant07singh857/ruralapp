// ABHA / ABDM integration (180-day world-class phase, partition A).
//
// HONESTY RULES (fail closed, never fake):
// - No ABDM registration exists yet. Without ABDM_CLIENT_ID /
//   ABDM_CLIENT_SECRET / ABDM_GATEWAY_URL / ABDM_HIP_ID / ABDM_HIU_ID in
//   env, every gateway operation throws AbdmNotConfiguredError (routes map
//   it to 503). Nothing here fabricates a verification, a consent grant, or
//   a data fetch.
// - A patient may RECORD their ABHA number/address locally; it is stored
//   AES-256-GCM encrypted (PHI_ENCRYPTION_KEY) with verificationStatus
//   PENDING. Only an authenticated gateway callback may set VERIFIED
//   (see canSetVerificationStatus). Format checks are NOT verification.
// - Endpoint/payload shapes follow the ABDM Gateway v0.5 contracts as
//   documented by NHA at the time of writing. They MUST be re-verified
//   against current NHA docs + sandbox during onboarding (bridge/HIP/HIU
//   registration, Fidelius payload encryption for data transfer, callback
//   URL registration) before any production use. Data-transfer encryption
//   is deliberately NOT implemented here — fetch flows throw
//   AbdmNotImplementedError rather than moving PHI in the clear.
//
// This module is DB-free (pure logic + injectable fetch) so it unit-tests
// without Prisma, same pattern as care-plan.ts / refill.ts. Models coded
// against: Patient ABHA fields + AbdmConsentArtefact + AbdmConsentEvent
// (see ~/workspace/ruralapp-180d-parts/A/schema-proposal.txt).

import crypto from 'crypto'

// ---------------------------------------------------------------------------
// ABHA number format
// ---------------------------------------------------------------------------

/** Strip separators patients commonly type (spaces, hyphens). */
export function normalizeAbhaNumber(input: string): string {
  return String(input ?? '').replace(/[\s-]/g, '')
}

export interface AbhaNumberValidation {
  valid: boolean
  /** 14-digit normalized form, present only when valid. */
  normalized?: string
  errors: string[]
  /**
   * Advisory only. NHA does not publish a checksum algorithm for ABHA
   * numbers, so a Verhoeff (Aadhaar-family) check is reported for typo
   * detection but NEVER gates acceptance — the gateway is authoritative.
   */
  checksumAdvisory: boolean | null
}

// Verhoeff tables (standard published constants).
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]

export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false
  let c = 0
  const reversed = digits.split('').reverse()
  for (let i = 0; i < reversed.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(reversed[i])]]
  }
  return c === 0
}

export function validateAbhaNumber(input: string): AbhaNumberValidation {
  const normalized = normalizeAbhaNumber(input)
  const errors: string[] = []
  if (!/^\d+$/.test(normalized)) errors.push('ABHA number must contain digits only')
  else if (normalized.length !== 14) errors.push('ABHA number must be exactly 14 digits')
  else if (/^(\d)\1{13}$/.test(normalized)) errors.push('ABHA number cannot be a repeated digit')
  if (errors.length) return { valid: false, errors, checksumAdvisory: null }
  return { valid: true, normalized, errors: [], checksumAdvisory: verhoeffValid(normalized) }
}

/** Display form XX-XXXX-XXXX-XXXX. Input must already be normalized. */
export function formatAbhaNumber(normalized: string): string {
  const d = normalizeAbhaNumber(normalized)
  if (d.length !== 14) return d
  return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6, 10)}-${d.slice(10)}`
}

/** Masked display from the full number — only last 4 ever shown. */
export function maskAbhaNumber(input: string): string {
  const d = normalizeAbhaNumber(input)
  return maskAbhaFromLast4(d.slice(-4))
}

/** Masked display from stored last-4 (no decryption needed for display). */
export function maskAbhaFromLast4(last4: string | null | undefined): string {
  const tail = String(last4 ?? '').replace(/\D/g, '').slice(-4)
  return `XX-XXXX-XXXX-${tail.padStart(4, 'X')}`
}

export function abhaLast4(input: string): string {
  return normalizeAbhaNumber(input).slice(-4)
}

// ---------------------------------------------------------------------------
// ABHA address (handle@abdm; @sbx in sandbox)
// ---------------------------------------------------------------------------

export const ABHA_ADDRESS_DOMAINS = ['abdm', 'sbx'] as const

export function normalizeAbhaAddress(input: string): string {
  const raw = String(input ?? '').trim().toLowerCase()
  if (!raw) return ''
  return raw.includes('@') ? raw : `${raw}@abdm`
}

export interface AbhaAddressValidation {
  valid: boolean
  normalized?: string
  errors: string[]
}

export function validateAbhaAddress(input: string): AbhaAddressValidation {
  const normalized = normalizeAbhaAddress(input)
  const errors: string[] = []
  const m = /^([a-z0-9][a-z0-9._]{2,63})@(abdm|sbx)$/.exec(normalized)
  if (!m) {
    errors.push('ABHA address must look like name@abdm (letters, digits, dot, underscore)')
  } else if (m[1].includes('..') || m[1].endsWith('.') || m[1].endsWith('_')) {
    errors.push('ABHA address handle cannot end with a dot/underscore or contain ".."')
  }
  if (errors.length) return { valid: false, errors }
  return { valid: true, normalized, errors: [] }
}

// ---------------------------------------------------------------------------
// Verification status — VERIFIED only via gateway callback
// ---------------------------------------------------------------------------

export const ABHA_VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'FAILED'] as const
export type AbhaVerificationStatus = (typeof ABHA_VERIFICATION_STATUSES)[number]
export type VerificationSource = 'PATIENT_LINK' | 'GATEWAY_CALLBACK' | 'ADMIN' | 'SYSTEM'

/**
 * The one rule that keeps us honest: nobody — not the patient, not an
 * admin — can mark an ABHA VERIFIED. Only an authenticated ABDM gateway
 * callback (shared-secret checked in the route) may do that. FAILED may
 * also only come from the gateway; re-linking resets to PENDING.
 */
export function canSetVerificationStatus(
  next: AbhaVerificationStatus,
  source: VerificationSource,
): boolean {
  if (next === 'PENDING') return source === 'PATIENT_LINK' || source === 'SYSTEM'
  return source === 'GATEWAY_CALLBACK'
}

// ---------------------------------------------------------------------------
// Sensitive-value encryption at rest (ABHA number, policy number, ...)
// AES-256-GCM, key from PHI_ENCRYPTION_KEY (32 bytes, base64 or hex).
// Format: v1.<iv b64url>.<authTag b64url>.<ciphertext b64url>
// ---------------------------------------------------------------------------

export class EncryptionNotConfiguredError extends Error {
  readonly code = 'ENCRYPTION_NOT_CONFIGURED'
  readonly status = 503
  constructor() {
    super('PHI_ENCRYPTION_KEY is not configured; refusing to store sensitive identifiers')
    this.name = 'EncryptionNotConfiguredError'
  }
}

function encryptionKey(env: Record<string, string | undefined> = process.env): Buffer {
  const raw = env.PHI_ENCRYPTION_KEY?.trim()
  if (!raw) throw new EncryptionNotConfiguredError()
  let key: Buffer | null = null
  if (/^[0-9a-fA-F]{64}$/.test(raw)) key = Buffer.from(raw, 'hex')
  else {
    try {
      const decoded = Buffer.from(raw, 'base64')
      if (decoded.length === 32) key = decoded
    } catch { /* fall through */ }
  }
  if (!key) throw new EncryptionNotConfiguredError()
  return key
}

export function isEncryptionConfigured(env: Record<string, string | undefined> = process.env): boolean {
  try {
    encryptionKey(env)
    return true
  } catch {
    return false
  }
}

export function encryptSensitiveValue(
  plaintext: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const key = encryptionKey(env)
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.')
}

export function decryptSensitiveValue(
  stored: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const key = encryptionKey(env)
  const parts = String(stored).split('.')
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Unrecognised encrypted value format')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'))
  decipher.setAuthTag(Buffer.from(parts[2], 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(parts[3], 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}

/**
 * Keyed HMAC for duplicate detection (same ABHA linked to two patients)
 * without storing a reversible or brute-forceable plain hash of a
 * 14-digit number. Domain-separated per identifier kind.
 */
export function hashSensitiveValue(
  value: string,
  domain: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const key = encryptionKey(env)
  return crypto.createHmac('sha256', key).update(`${domain}:${value}`).digest('hex')
}

/** Timing-safe shared-secret check for gateway/TPA callbacks. Fail closed. */
export function verifyCallbackSecret(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!provided || !expected) return false
  const a = Buffer.from(String(provided))
  const b = Buffer.from(String(expected))
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

// --- Callback replay protection + optional gateway signature (HIGH 22) ----
// No NHA gateway JWT/public-key spec or env exists in this codebase yet, so
// callbacks are authenticated by the shared secret PLUS a fresh timestamp
// and a single-use nonce (claimed in AuditLog by the routes before any
// state change). If ABDM_CALLBACK_SIGNING_SECRET is configured, an
// HMAC-SHA256 signature over `${timestamp}.${nonce}.${rawBody}` is ALSO
// required (x-abdm-signature, hex). Stale/future timestamps and replayed
// nonces never mark anything VERIFIED/GRANTED. Residual: a holder of the
// shared secret can still mint a fresh-nonce callback until real NHA
// gateway JWT/signature verification lands at onboarding.

export const ABDM_CALLBACK_MAX_SKEW_SEC = 300

export type CallbackFreshnessVerdict =
  | { ok: true; timestamp: string; nonce: string; nonceHash: string }
  | { ok: false; code: string; message: string }

export function callbackNonceHash(nonce: string): string {
  return crypto.createHash('sha256').update(`abdm-callback:${nonce}`).digest('hex')
}

/** Timestamp (unix seconds or ISO) within +-5min + a well-formed nonce. */
export function verifyCallbackFreshness(input: {
  timestamp?: string | null
  nonce?: string | null
  now?: Date
}): CallbackFreshnessVerdict {
  const nonce = (input.nonce ?? '').trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(nonce)) {
    return { ok: false, code: 'CALLBACK_NONCE_REQUIRED', message: 'A single-use callback nonce (x-abdm-nonce) is required' }
  }
  const raw = (input.timestamp ?? '').trim()
  if (!raw) {
    return { ok: false, code: 'CALLBACK_TIMESTAMP_REQUIRED', message: 'A callback timestamp (x-abdm-timestamp) is required' }
  }
  const ms = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw)
  if (!Number.isFinite(ms)) {
    return { ok: false, code: 'CALLBACK_TIMESTAMP_INVALID', message: 'Callback timestamp is not parseable' }
  }
  const nowMs = (input.now ?? new Date()).getTime()
  if (Math.abs(nowMs - ms) > ABDM_CALLBACK_MAX_SKEW_SEC * 1000) {
    return { ok: false, code: 'CALLBACK_STALE', message: 'Callback timestamp is outside the accepted window; refusing (possible replay)' }
  }
  return { ok: true, timestamp: raw, nonce, nonceHash: callbackNonceHash(nonce) }
}

export function signCallbackPayload(input: {
  timestamp: string; nonce: string; rawBody: string; secret: string
}): string {
  return crypto.createHmac('sha256', input.secret)
    .update(`${input.timestamp}.${input.nonce}.${input.rawBody}`).digest('hex')
}

/** Required only when a signing secret is configured; fail closed then. */
export function verifyCallbackSignature(input: {
  timestamp: string; nonce: string; rawBody: string
  signature?: string | null; secret?: string | null
}): { ok: true; signatureChecked: boolean } | { ok: false; code: string; message: string } {
  if (!input.secret?.trim()) return { ok: true, signatureChecked: false }
  const provided = (input.signature ?? '').trim().toLowerCase().replace(/^sha256=/, '')
  if (!/^[0-9a-f]{64}$/.test(provided)) {
    return { ok: false, code: 'CALLBACK_SIGNATURE_REQUIRED', message: 'A valid x-abdm-signature is required' }
  }
  const expected = signCallbackPayload({ ...input, secret: input.secret })
  const a = Buffer.from(provided); const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, code: 'CALLBACK_SIGNATURE_INVALID', message: 'Callback signature does not match' }
  }
  return { ok: true, signatureChecked: true }
}

/** Consent may only be requested for a gateway-VERIFIED ABHA. */
export function canRequestAbdmConsent(patient: {
  abhaAddress?: string | null; abhaVerificationStatus?: string | null
} | null | undefined): { ok: true } | { ok: false; code: string; message: string } {
  if (!patient?.abhaAddress) {
    return { ok: false, code: 'ABHA_NOT_LINKED', message: 'Link your ABHA address before requesting consent' }
  }
  if (patient.abhaVerificationStatus !== 'VERIFIED') {
    return { ok: false, code: 'ABHA_NOT_VERIFIED', message: 'ABHA ownership is not verified yet; consent cannot be requested for an unverified ABHA' }
  }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// ABDM gateway configuration + client (env-gated, fail closed)
// ---------------------------------------------------------------------------

export interface AbdmConfig {
  configured: boolean
  /** Names of missing env vars (never values). */
  missing: string[]
  gatewayUrl: string | null
  hipId: string | null
  hiuId: string | null
  /** Consent-manager id header: 'sbx' sandbox, 'abdm' production. */
  cmId: string
  callbackConfigured: boolean
}

export function getAbdmConfig(env: Record<string, string | undefined> = process.env): AbdmConfig {
  const required: Record<string, string | undefined> = {
    ABDM_CLIENT_ID: env.ABDM_CLIENT_ID,
    ABDM_CLIENT_SECRET: env.ABDM_CLIENT_SECRET,
    ABDM_GATEWAY_URL: env.ABDM_GATEWAY_URL,
    ABDM_HIP_ID: env.ABDM_HIP_ID,
    ABDM_HIU_ID: env.ABDM_HIU_ID,
  }
  const missing = Object.entries(required)
    .filter(([, v]) => !v || !String(v).trim())
    .map(([k]) => k)
  return {
    configured: missing.length === 0,
    missing,
    gatewayUrl: env.ABDM_GATEWAY_URL?.replace(/\/+$/, '') || null,
    hipId: env.ABDM_HIP_ID || null,
    hiuId: env.ABDM_HIU_ID || null,
    cmId: env.ABDM_CM_ID?.trim() || 'sbx',
    callbackConfigured: Boolean(env.ABDM_CALLBACK_SECRET?.trim()),
  }
}

export class AbdmNotConfiguredError extends Error {
  readonly code = 'ABDM_NOT_CONFIGURED'
  readonly status = 503
  readonly missing: string[]
  constructor(missing: string[]) {
    super(`ABDM gateway is not configured (missing: ${missing.join(', ') || 'unknown'}). ` +
      'NHA onboarding + env configuration required; no verification was performed.')
    this.name = 'AbdmNotConfiguredError'
    this.missing = missing
  }
}

export class AbdmNotImplementedError extends Error {
  readonly code = 'ABDM_NOT_IMPLEMENTED'
  readonly status = 503
  constructor(what: string) {
    super(`${what} is not implemented yet: it requires completed NHA onboarding ` +
      '(registered HIP/HIU, approved auth flow, Fidelius encryption, registered callbacks). ' +
      'Nothing was sent and no success is claimed.')
    this.name = 'AbdmNotImplementedError'
  }
}

export class AbdmGatewayError extends Error {
  readonly code = 'ABDM_GATEWAY_ERROR'
  readonly status = 502
  readonly gatewayStatus: number
  constructor(gatewayStatus: number, message: string) {
    super(message)
    this.name = 'AbdmGatewayError'
    this.gatewayStatus = gatewayStatus
  }
}

// ABDM consent purpose codes (NHA consent artefact spec).
export const ABDM_PURPOSE_CODES = [
  'CAREMGT', 'BTG', 'PUBHLTH', 'HPAYMT', 'DSRCH', 'PATRQT',
] as const
export type AbdmPurposeCode = (typeof ABDM_PURPOSE_CODES)[number]

export const ABDM_HI_TYPES = [
  'Prescription', 'DiagnosticReport', 'OPConsultation', 'DischargeSummary',
  'ImmunizationRecord', 'HealthDocumentRecord', 'WellnessRecord',
] as const
export type AbdmHiType = (typeof ABDM_HI_TYPES)[number]

export interface ConsentRequestInput {
  /** Patient ABHA address, e.g. name@abdm. */
  patientAbhaAddress: string
  purposeCode: AbdmPurposeCode
  purposeText: string
  hiTypes: AbdmHiType[]
  dateRangeFrom: Date
  dateRangeTo: Date
  /** Artefact expiry (dataEraseAt); must be in the future. */
  expiryAt: Date
  requesterName: string
  requesterIdentifierType: string
  requesterIdentifierValue: string
  accessMode?: 'VIEW' | 'STORE' | 'QUERY' | 'STREAM'
}

/** Pure payload builder for POST /consent-requests/init (v0.5 shape). */
export function buildConsentRequestPayload(
  input: ConsentRequestInput,
  ids: { requestId: string; hiuId: string; timestamp?: Date },
): Record<string, unknown> {
  const ts = (ids.timestamp ?? new Date()).toISOString()
  return {
    requestId: ids.requestId,
    timestamp: ts,
    consent: {
      purpose: { text: input.purposeText, code: input.purposeCode, refUri: 'http://terminology.hl7.org/ValueSet/v3-ActReason' },
      patient: { id: input.patientAbhaAddress },
      hiu: { id: ids.hiuId },
      requester: {
        name: input.requesterName,
        identifier: { type: input.requesterIdentifierType, value: input.requesterIdentifierValue },
      },
      hiTypes: input.hiTypes,
      permission: {
        accessMode: input.accessMode ?? 'VIEW',
        dateRange: { from: input.dateRangeFrom.toISOString(), to: input.dateRangeTo.toISOString() },
        dataEraseAt: input.expiryAt.toISOString(),
        frequency: { unit: 'HOUR', value: 1, repeats: 0 },
      },
    },
  }
}

export interface AbdmGateway {
  readonly config: AbdmConfig
  getAccessToken(): Promise<string>
  /** Sends consent request; resolves ONLY with the request id. Grant/deny
   *  arrives later via callback — this never implies consent. */
  initiateConsentRequest(input: ConsentRequestInput): Promise<{ requestId: string }>
  revokeConsent(artefactId: string): Promise<void>
  /** ABHA ownership verification flow — needs NHA-approved auth mode. */
  initiateLinkVerification(patientId: string): Promise<never>
  /** HIU data fetch — needs Fidelius encryption; not implemented. */
  requestHealthData(artefactId: string): Promise<never>
}

export function createAbdmGateway(opts: {
  env?: Record<string, string | undefined>
  fetchFn?: typeof fetch
} = {}): AbdmGateway {
  const env = opts.env ?? process.env
  const fetchFn = opts.fetchFn ?? fetch
  const config = getAbdmConfig(env)
  let tokenCache: { token: string; expiresAtMs: number } | null = null

  function assertConfigured() {
    if (!config.configured) throw new AbdmNotConfiguredError(config.missing)
  }

  async function gatewayFetch(path: string, init: RequestInit): Promise<Response> {
    assertConfigured()
    const token = await getAccessToken()
    const res = await fetchFn(`${config.gatewayUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-CM-ID': config.cmId,
        'REQUEST-ID': crypto.randomUUID(),
        TIMESTAMP: new Date().toISOString(),
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
      // Never echo gateway body (may contain PHI/identifiers) to clients.
      throw new AbdmGatewayError(res.status, `ABDM gateway request failed (${res.status})`)
    }
    return res
  }

  async function getAccessToken(): Promise<string> {
    assertConfigured()
    if (tokenCache && tokenCache.expiresAtMs > Date.now() + 30_000) return tokenCache.token
    const res = await fetchFn(`${config.gatewayUrl}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: env.ABDM_CLIENT_ID,
        clientSecret: env.ABDM_CLIENT_SECRET,
        grantType: 'client_credentials',
      }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new AbdmGatewayError(res.status, `ABDM session request failed (${res.status})`)
    const body = (await res.json().catch(() => null)) as
      | { accessToken?: string; expiresIn?: number }
      | null
    if (!body?.accessToken) throw new AbdmGatewayError(res.status, 'ABDM session response had no access token')
    tokenCache = {
      token: body.accessToken,
      expiresAtMs: Date.now() + Math.max(60, body.expiresIn ?? 900) * 1000,
    }
    return body.accessToken
  }

  return {
    config,
    getAccessToken,
    async initiateConsentRequest(input) {
      assertConfigured()
      if (input.expiryAt.getTime() <= Date.now()) {
        throw new AbdmGatewayError(400, 'Consent expiry must be in the future')
      }
      const requestId = crypto.randomUUID()
      const payload = buildConsentRequestPayload(input, { requestId, hiuId: config.hiuId as string })
      await gatewayFetch('/consent-requests/init', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      // 2xx/202 = request accepted for delivery only. The artefact itself
      // (GRANTED/DENIED) arrives via the consent callback.
      return { requestId }
    },
    async revokeConsent(artefactId) {
      assertConfigured()
      await gatewayFetch('/consents/revoke', {
        method: 'POST',
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          consent: { id: artefactId },
        }),
      })
    },
    async initiateLinkVerification() {
      assertConfigured()
      throw new AbdmNotImplementedError('ABHA link verification')
    },
    async requestHealthData() {
      assertConfigured()
      throw new AbdmNotImplementedError('ABDM health-data fetch (HIU)')
    },
  }
}

// ---------------------------------------------------------------------------
// Consent artefact state machine (HIP/HIU)
//   REQUESTED -> GRANTED | DENIED | EXPIRED | REVOKED
//   GRANTED   -> DATA_FETCH_REQUESTED | REVOKED | EXPIRED
//   DATA_FETCH_REQUESTED -> DATA_RECEIVED | DATA_FETCH_FAILED | REVOKED | EXPIRED
//   DATA_FETCH_FAILED    -> DATA_FETCH_REQUESTED (retry) | REVOKED | EXPIRED
//   DATA_RECEIVED        -> DATA_FETCH_REQUESTED (more data) | REVOKED | EXPIRED
//   DENIED / REVOKED / EXPIRED are terminal.
// ---------------------------------------------------------------------------

export const CONSENT_ARTEFACT_STATUSES = [
  'REQUESTED', 'GRANTED', 'DENIED', 'DATA_FETCH_REQUESTED',
  'DATA_RECEIVED', 'DATA_FETCH_FAILED', 'REVOKED', 'EXPIRED',
] as const
export type ConsentArtefactStatus = (typeof CONSENT_ARTEFACT_STATUSES)[number]

export const CONSENT_TRANSITIONS: Record<ConsentArtefactStatus, ConsentArtefactStatus[]> = {
  REQUESTED: ['GRANTED', 'DENIED', 'EXPIRED', 'REVOKED'],
  GRANTED: ['DATA_FETCH_REQUESTED', 'REVOKED', 'EXPIRED'],
  DENIED: [],
  DATA_FETCH_REQUESTED: ['DATA_RECEIVED', 'DATA_FETCH_FAILED', 'REVOKED', 'EXPIRED'],
  DATA_RECEIVED: ['DATA_FETCH_REQUESTED', 'REVOKED', 'EXPIRED'],
  DATA_FETCH_FAILED: ['DATA_FETCH_REQUESTED', 'REVOKED', 'EXPIRED'],
  REVOKED: [],
  EXPIRED: [],
}

export function isConsentTerminal(status: string): boolean {
  return status === 'DENIED' || status === 'REVOKED' || status === 'EXPIRED'
}

export function canConsentTransition(from: string, to: string): boolean {
  const allowed = CONSENT_TRANSITIONS[from as ConsentArtefactStatus]
  return Boolean(allowed && allowed.includes(to as ConsentArtefactStatus))
}

export class ConsentTransitionError extends Error {
  readonly code = 'INVALID_CONSENT_TRANSITION'
  readonly status = 409
  constructor(from: string, to: string) {
    super(`Consent artefact cannot move from ${from} to ${to}`)
    this.name = 'ConsentTransitionError'
  }
}

export function assertConsentTransition(from: string, to: string): void {
  if (!canConsentTransition(from, to)) throw new ConsentTransitionError(from, to)
}

export interface ConsentArtefactLike {
  status: string
  expiryAt?: Date | string | null
  dateRangeFrom?: Date | string | null
  dateRangeTo?: Date | string | null
}

/** Status as of `now`: non-terminal artefacts past expiry read EXPIRED. */
export function effectiveConsentStatus(
  artefact: ConsentArtefactLike,
  now: Date = new Date(),
): string {
  if (isConsentTerminal(artefact.status)) return artefact.status
  if (artefact.expiryAt && new Date(artefact.expiryAt).getTime() <= now.getTime()) return 'EXPIRED'
  return artefact.status
}

/**
 * May health data be requested/used under this artefact right now?
 * Fail closed: only GRANTED-family states, unexpired, and the requested
 * data date (if given) inside the artefact's date range.
 */
export function isConsentUsable(
  artefact: ConsentArtefactLike,
  now: Date = new Date(),
  dataDate?: Date,
): boolean {
  const status = effectiveConsentStatus(artefact, now)
  if (!['GRANTED', 'DATA_FETCH_REQUESTED', 'DATA_RECEIVED', 'DATA_FETCH_FAILED'].includes(status)) {
    return false
  }
  if (dataDate) {
    if (artefact.dateRangeFrom && dataDate.getTime() < new Date(artefact.dateRangeFrom).getTime()) return false
    if (artefact.dateRangeTo && dataDate.getTime() > new Date(artefact.dateRangeTo).getTime()) return false
  }
  return true
}
