// Universal login (papa: "universal login" + "ek app me sab kuch" +
// "jo insan ko app nhi chalne aata hai unke liye hai").
//
// ONE identity for every role: a single mobile-OTP login (no password
// required) whose User row may hold MANY roles (legacy User.role primary +
// UserRole rows). The session JWT carries `role` = the ACTIVE role (what
// requireRole authorizes) and `roles` = every held role. Switching role
// re-issues the JWT only after the server re-reads UserRole from the DB —
// a client-supplied role is never trusted, and getSession re-checks that
// the active role is still held, so revoking a role kills it on the next
// request instead of at JWT expiry.
//
// Staying logged in on your own device: short-ish access JWT (existing
// 7d default kept for compatibility) + a long-lived REFRESH token
// (90 days, httpOnly cookie, hash-only storage, ROTATED on every use,
// reuse of an old token revokes the whole family). PIN / fingerprint-face
// unlock was removed 2026-12-21 (owner order); SUPER_ADMIN WebAuthn MFA
// (src/lib/webauthn.ts + /auth/webauthn) is a separate admin step-up and
// stays.
//
// Storage without schema change (parallel DB agent owns migrations):
// refresh families, last-used role, Google subject binding and
// assisted-login OTPs live as DomainEvent rows (latest event per aggregate
// wins — same pattern as WebAuthn credentials). Dedicated tables are
// proposed in docs/UNIVERSAL_LOGIN.md; the shapes below map 1:1 onto them.
//
// Security invariants kept: OTP is never in any response, OTP/refresh
// secrets are stored only as hashes, errors are enumeration-safe, admin
// MFA (ADMIN_MFA_REQUIRED + step-up gate) is untouched.

import crypto from 'crypto'
import { signSession, type SessionPayload } from '@/lib/auth'
import { normalizeRoles, resolveLanding, type AppRole, type Landing } from '@/lib/role-home'

export const REFRESH_COOKIE_NAME = 'swasth-refresh'
export const REFRESH_TTL_SEC = 90 * 24 * 60 * 60
export const ACCESS_TTL = process.env.JWT_EXPIRES_IN || '7d'
export const ASSISTED_TTL_SEC = 30 * 60
export const ASSISTED_OTP_TTL_SEC = 300
export const ASSISTED_OTP_MAX_ATTEMPTS = 5

/** Roles that may initiate an assisted login for a patient. */
export const ASSISTED_INITIATOR_ROLES = ['ASHA_WORKER', 'PHARMACY_ADMIN', 'PHARMACIST', 'PATIENT', 'FAMILY_MEMBER'] as const

/**
 * What an assisted session may do — and nothing else. Enforced in
 * getSession (src/lib/api.ts) for every request carrying a scope claim:
 * ordering medicine, booking an appointment and viewing own requests.
 * No role switch, no family switch, no records export, no admin.
 */
export const ASSISTED_SCOPES = ['ORDER_MEDICINE', 'BOOK_APPOINTMENT', 'VIEW_REQUESTS'] as const
export type AssistedScope = (typeof ASSISTED_SCOPES)[number]

const ASSISTED_ALLOWLIST: { scope: AssistedScope; method: string; pattern: RegExp }[] = [
  { scope: 'ORDER_MEDICINE', method: 'POST', pattern: /^\/api\/v1\/medicine-requests\/?$/ },
  { scope: 'ORDER_MEDICINE', method: 'POST', pattern: /^\/api\/v1\/orders\/?$/ },
  { scope: 'BOOK_APPOINTMENT', method: 'POST', pattern: /^\/api\/v1\/appointments\/?$/ },
  { scope: 'VIEW_REQUESTS', method: 'GET', pattern: /^\/api\/v1\/(medicine-requests|orders|appointments)(\/[^/]+)?\/?$/ },
  { scope: 'VIEW_REQUESTS', method: 'GET', pattern: /^\/api\/v1\/auth\/universal\/?$/ },
]

export function assistedScopeAllows(
  scope: readonly string[] | undefined,
  method: string,
  pathname: string,
  assistedBy?: string,
): boolean {
  // Fail closed (security fix 2026-12-16): an ASSISTED token (assistedBy
  // claim present) with an empty/absent/unknown scope is NOT a full
  // session — it may do nothing. Only a token with no assistedBy at all
  // is a full own session.
  if (assistedBy) {
    if (!scope || scope.length === 0) return false
    return ASSISTED_ALLOWLIST.some(
      (rule) => scope.includes(rule.scope) && rule.method === method.toUpperCase() && rule.pattern.test(pathname),
    )
  }
  if (!scope || scope.length === 0) return true // full own session
  return ASSISTED_ALLOWLIST.some(
    (rule) => scope.includes(rule.scope) && rule.method === method.toUpperCase() && rule.pattern.test(pathname),
  )
}

export function isAssistedSession(session: { scope?: string[]; assistedBy?: string } | null | undefined): boolean {
  // assistedBy alone marks an assisted session, whatever the scope claim
  // says — an empty scope must never widen it into a full session.
  return Boolean(session?.assistedBy)
}

// ---------------------------------------------------------------------------
// Pure decisions (unit-tested, DB-free)
// ---------------------------------------------------------------------------

export interface RefreshRecord {
  userId: string
  tokenHash: string
  generation: number
  expiresAt: string // ISO
  revoked: boolean
  /** Hashes of already-rotated tokens; presenting one = reuse/theft. */
  usedHashes: string[]
}

export type RefreshDecision =
  | { ok: true }
  | { ok: false; code: 'REFRESH_INVALID' | 'REFRESH_EXPIRED' | 'REFRESH_REVOKED' | 'REFRESH_REUSE_DETECTED' }

export function evaluateRefresh(
  record: RefreshRecord | null,
  presentedHash: string,
  now: Date = new Date(),
): RefreshDecision {
  if (!record) return { ok: false, code: 'REFRESH_INVALID' }
  if (record.revoked) return { ok: false, code: 'REFRESH_REVOKED' }
  if (new Date(record.expiresAt).getTime() <= now.getTime()) return { ok: false, code: 'REFRESH_EXPIRED' }
  if (timingSafeEqualHex(record.tokenHash, presentedHash)) return { ok: true }
  if (record.usedHashes.some((h) => timingSafeEqualHex(h, presentedHash))) {
    return { ok: false, code: 'REFRESH_REUSE_DETECTED' }
  }
  return { ok: false, code: 'REFRESH_INVALID' }
}

/** Rotate: old hash becomes used (reuse-detectable), generation +1. */
export function rotatedRefreshRecord(record: RefreshRecord, newHash: string, now: Date = new Date()): RefreshRecord {
  return {
    ...record,
    tokenHash: newHash,
    generation: record.generation + 1,
    expiresAt: new Date(now.getTime() + REFRESH_TTL_SEC * 1000).toISOString(),
    usedHashes: [...record.usedHashes, record.tokenHash].slice(-20),
  }
}

export interface FamilyConsentRow {
  granteeId: string
  granteeType: string
  scope: string
  status: string
  expiresAt: Date | string | null
  revokedAt: Date | string | null
}

/**
 * May this login open `member`'s profile? Self always. Another family
 * member's profile needs an ACTIVE consent (ALL / HEALTH_RECORDS) granted
 * to that member — the account holder records it via POST /consents, so an
 * adult parent's records are never opened silently. A member belonging to
 * a different patient is never switchable from here.
 */
export function evaluateFamilyProfileAccess(args: {
  member: { id: string; patientId: string; relationship: string }
  ownPatientId: string | null | undefined
  consents: FamilyConsentRow[]
  now?: Date
}): { ok: true; via: 'self' | 'consent' } | { ok: false; code: string } {
  const now = args.now ?? new Date()
  if (!args.ownPatientId || args.member.patientId !== args.ownPatientId) {
    return { ok: false, code: 'FAMILY_PROFILE_NOT_OWNED' }
  }
  if (args.member.relationship === 'Self') return { ok: true, via: 'self' }
  const granted = args.consents.some(
    (c) =>
      c.granteeType === 'FAMILY_MEMBER' &&
      c.granteeId === args.member.id &&
      (c.scope === 'ALL' || c.scope === 'HEALTH_RECORDS') &&
      c.status === 'ACTIVE' &&
      !c.revokedAt &&
      (!c.expiresAt || new Date(c.expiresAt).getTime() > now.getTime()),
  )
  return granted ? { ok: true, via: 'consent' } : { ok: false, code: 'FAMILY_CONSENT_REQUIRED' }
}

export interface GoogleProfile {
  sub: string
  email: string
  emailVerified: boolean
}

/**
 * Google is a SECONDARY login only. It may sign in / link ONLY an account
 * that already proved ownership (OTP-verified phone or verified email),
 * and once linked the Google `sub` is bound — a later Google account with
 * the same email but a different sub is refused (no takeover by email
 * recycling). Unknown emails must do mobile OTP first; Google never
 * creates a parallel identity.
 */
export function googleLinkDecision(args: {
  profile: GoogleProfile
  existingUser: { id: string; isVerified: boolean; phone: string | null } | null
  boundSub: string | null
}): { ok: true; action: 'login' | 'link-and-login' } | { ok: false; code: string } {
  if (!args.profile.emailVerified) return { ok: false, code: 'GOOGLE_EMAIL_UNVERIFIED' }
  if (!args.existingUser) return { ok: false, code: 'GOOGLE_OTP_FIRST' }
  if (!args.existingUser.isVerified) return { ok: false, code: 'GOOGLE_OTP_FIRST' }
  if (args.boundSub && args.boundSub !== args.profile.sub) return { ok: false, code: 'GOOGLE_SUBJECT_MISMATCH' }
  return { ok: true, action: args.boundSub ? 'login' : 'link-and-login' }
}

export function googleConfig(env: Record<string, string | undefined> = process.env): { clientId: string } | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  if (!clientId || env.GOOGLE_LOGIN_ENABLED !== 'true') return null
  return { clientId }
}

// ---------------------------------------------------------------------------
// Hashing helpers
// ---------------------------------------------------------------------------

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb)
}

// ---------------------------------------------------------------------------
// DomainEvent-backed state (no schema change; see header)
// ---------------------------------------------------------------------------

type Db = any // Prisma client; structural to keep this lib testable

async function appendEvent(
  db: Db, eventType: string, aggregateType: string, aggregateId: string,
  payload: unknown, actorId?: string, createdAt?: Date,
) {
  await db.domainEvent.create({
    data: {
      eventType, aggregateType, aggregateId,
      payload: JSON.stringify(payload), actorId: actorId ?? null,
      // Explicit timestamp: Postgres CURRENT_TIMESTAMP is transaction
      // start, so a transaction that waited on the refresh-family lock
      // would stamp its event EARLIER than the rotation it followed
      // and latest-by-createdAt would resurrect the stale record.
      ...(createdAt ? { createdAt } : {}),
    },
  })
}

async function latestEventRow<T>(
  db: Db, aggregateType: string, aggregateId: string, eventTypes: string[],
): Promise<{ record: T; createdAt: Date | null } | null> {
  const row = await db.domainEvent.findFirst({
    where: { aggregateType, aggregateId, eventType: { in: eventTypes } },
    orderBy: { createdAt: 'desc' },
  })
  if (!row) return null
  try {
    return { record: JSON.parse(row.payload) as T, createdAt: row.createdAt ? new Date(row.createdAt) : null }
  } catch { return null }
}

async function latestEvent<T>(db: Db, aggregateType: string, aggregateId: string, eventTypes: string[]): Promise<T | null> {
  return (await latestEventRow<T>(db, aggregateType, aggregateId, eventTypes))?.record ?? null
}

/** Strictly-after timestamp so per-family event order is total. */
function nextEventTime(prev: Date | null | undefined): Date {
  const now = Date.now()
  const prevMs = prev ? prev.getTime() : 0
  return new Date(Math.max(now, prevMs + 1))
}

/**
 * Serialize read-modify-write on ONE refresh family (audit C-H03):
 * concurrent rotations/revokes of the same family run one at a time
 * inside a transaction holding a Postgres advisory lock keyed by
 * familyId (same pattern as appointment slot claiming). Without this,
 * two concurrent refreshes both read generation N and both append a
 * rotation — one client's new token is silently invalid, or a revoke
 * racing a rotation resurrects the family. Hash collisions on the
 * lock key only add harmless extra serialization.
 * Falls back to running unlocked only when the client has no
 * $transaction (unit-test fakes); the real Prisma client always does.
 */
async function withRefreshFamilyLock<T>(db: Db, familyId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (typeof db?.$transaction !== 'function') return fn(db)
  return db.$transaction(async (tx: Db) => {
    if (typeof tx?.$executeRaw === 'function') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`refresh-family:${familyId}`}))`
    }
    return fn(tx)
  })
}

export async function readLastRole(db: Db, userId: string): Promise<AppRole | null> {
  const rec = await latestEvent<{ role: string }>(db, 'UniversalLogin', userId, ['LAST_ROLE'])
  return rec && normalizeRoles([rec.role]).length ? (rec.role as AppRole) : null
}

export async function writeLastRole(db: Db, userId: string, role: AppRole): Promise<void> {
  await appendEvent(db, 'LAST_ROLE', 'UniversalLogin', userId, { role, at: new Date().toISOString() }, userId)
}

export async function readGoogleSub(db: Db, userId: string): Promise<string | null> {
  const rec = await latestEvent<{ sub: string }>(db, 'UniversalLogin', userId, ['GOOGLE_LINKED'])
  return rec?.sub ?? null
}

export async function writeGoogleSub(db: Db, userId: string, sub: string): Promise<void> {
  await appendEvent(db, 'GOOGLE_LINKED', 'UniversalLogin', userId, { sub, at: new Date().toISOString() }, userId)
}

// --- Refresh families ------------------------------------------------------

export interface IssuedRefresh { token: string; familyId: string; expiresAt: string }

function newRefreshToken(familyId: string): { token: string; hash: string } {
  const secret = crypto.randomBytes(32).toString('base64url')
  return { token: `${familyId}.${secret}`, hash: sha256Hex(secret) }
}

export function parseRefreshToken(token: string | null | undefined): { familyId: string; hash: string } | null {
  if (!token) return null
  const dot = token.indexOf('.')
  if (dot <= 0 || dot === token.length - 1) return null
  const familyId = token.slice(0, dot)
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(familyId)) return null
  return { familyId, hash: sha256Hex(token.slice(dot + 1)) }
}

export async function issueRefreshFamily(db: Db, userId: string): Promise<IssuedRefresh> {
  const familyId = crypto.randomBytes(16).toString('base64url')
  const { token, hash } = newRefreshToken(familyId)
  const record: RefreshRecord = {
    userId,
    tokenHash: hash,
    generation: 1,
    expiresAt: new Date(Date.now() + REFRESH_TTL_SEC * 1000).toISOString(),
    revoked: false,
    usedHashes: [],
  }
  await appendEvent(db, 'REFRESH_ISSUED', 'RefreshFamily', familyId, record, userId, new Date())
  return { token, familyId, expiresAt: record.expiresAt }
}

export async function readRefreshFamily(db: Db, familyId: string): Promise<RefreshRecord | null> {
  return latestEvent<RefreshRecord>(db, 'RefreshFamily', familyId, ['REFRESH_ISSUED', 'REFRESH_ROTATED', 'REFRESH_REVOKED'])
}

/**
 * Rotate a presented refresh token. Reuse of an already-rotated token
 * revokes the whole family (theft signal) and fails closed. The whole
 * read-decide-append runs under the per-family advisory lock, so a
 * concurrent second presentation of the same token is evaluated
 * against the post-rotation record (reuse), never against a stale
 * snapshot that would let both rotations succeed.
 */
export async function rotateRefreshToken(
  db: Db,
  presented: string | null | undefined,
): Promise<{ ok: true; userId: string; refresh: IssuedRefresh } | { ok: false; code: string }> {
  const parsed = parseRefreshToken(presented)
  if (!parsed) return { ok: false, code: 'REFRESH_INVALID' }
  const outcome = await withRefreshFamilyLock(db, parsed.familyId, async (tx) => {
    const latest = await latestEventRow<RefreshRecord>(
      tx, 'RefreshFamily', parsed.familyId, ['REFRESH_ISSUED', 'REFRESH_ROTATED', 'REFRESH_REVOKED'],
    )
    const record = latest?.record ?? null
    const decision = evaluateRefresh(record, parsed.hash)
    if (!decision.ok) {
      if (decision.code === 'REFRESH_REUSE_DETECTED' && record && !record.revoked) {
        await appendEvent(
          tx, 'REFRESH_REVOKED', 'RefreshFamily', parsed.familyId,
          { ...record, revoked: true }, record.userId, nextEventTime(latest?.createdAt),
        )
        return { ok: false as const, code: decision.code, reuseUserId: record.userId }
      }
      return { ok: false as const, code: decision.code, reuseUserId: null }
    }
    const { token, hash } = newRefreshToken(parsed.familyId)
    const next = rotatedRefreshRecord(record!, hash)
    await appendEvent(
      tx, 'REFRESH_ROTATED', 'RefreshFamily', parsed.familyId,
      next, record!.userId, nextEventTime(latest?.createdAt),
    )
    return {
      ok: true as const, userId: record!.userId,
      refresh: { token, familyId: parsed.familyId, expiresAt: next.expiresAt },
    }
  })
  // Audit after the transaction commits (a failed audit insert inside
  // the tx would abort it; audit is best-effort by design).
  if (!outcome.ok && outcome.reuseUserId) {
    await audit(db, outcome.reuseUserId, null, 'REFRESH_REUSE_DETECTED', parsed.familyId)
  }
  return outcome.ok
    ? { ok: true, userId: outcome.userId, refresh: outcome.refresh }
    : { ok: false, code: outcome.code }
}

/** Revoke one family under its lock; returns true if this call revoked it. */
async function revokeRefreshFamilyById(db: Db, familyId: string, expectedUserId?: string): Promise<boolean> {
  return withRefreshFamilyLock(db, familyId, async (tx) => {
    const latest = await latestEventRow<RefreshRecord>(
      tx, 'RefreshFamily', familyId, ['REFRESH_ISSUED', 'REFRESH_ROTATED', 'REFRESH_REVOKED'],
    )
    const record = latest?.record ?? null
    if (!record || record.revoked) return false
    if (expectedUserId && record.userId !== expectedUserId) return false
    await appendEvent(
      tx, 'REFRESH_REVOKED', 'RefreshFamily', familyId,
      { ...record, revoked: true }, record.userId, nextEventTime(latest?.createdAt),
    )
    return true
  })
}

export async function revokeRefreshFamily(db: Db, presented: string | null | undefined): Promise<void> {
  const parsed = parseRefreshToken(presented)
  if (!parsed) return
  await revokeRefreshFamilyById(db, parsed.familyId)
}

/**
 * Revoke EVERY refresh family belonging to a user (password reset/change).
 * Bumping tokenVersion kills access JWTs, but a retained refresh cookie
 * would otherwise mint a fresh session with the new tv — so credential
 * resets must kill the families too. Returns how many were revoked.
 * Each family is revoked under its own lock (a rotation racing the
 * reset cannot resurrect it). Known remaining limit: discovery scans
 * the newest 500 family events for the user, so a user with >500
 * historical family events could have an older live family missed —
 * the tokenVersion bump still kills its access tokens, and rotation
 * would be needed to mint new ones (audit C-H03, needs a dedicated
 * refresh table to fully close).
 */
export async function revokeAllRefreshFamilies(db: Db, userId: string): Promise<number> {
  const rows = await db.domainEvent.findMany({
    where: { aggregateType: 'RefreshFamily', actorId: userId },
    select: { aggregateId: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  })
  const familyIds: string[] = [...new Set<string>((rows as any[]).map((r) => String(r.aggregateId)))]
  let revoked = 0
  for (const familyId of familyIds) {
    if (await revokeRefreshFamilyById(db, familyId, userId)) revoked++
  }
  return revoked
}

// ---------------------------------------------------------------------------
// Identity + session issuance
// ---------------------------------------------------------------------------

export interface Identity {
  user: any
  roles: AppRole[]
  patientId?: string
  doctorId?: string
  pharmacyId?: string
  labId?: string
}

/** Load the identity and EVERY role it holds, straight from the DB. */
export async function loadIdentity(db: Db, userId: string): Promise<Identity | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      patient: { select: { id: true } },
      doctor: { select: { id: true } },
      pharmacy: { select: { id: true } },
      lab: { select: { id: true } },
      userRoles: { include: { role: { select: { name: true } } } },
    },
  })
  if (!user || !user.active) return null
  const roles = normalizeRoles(
    (user.userRoles ?? []).map((ur: any) => ur.role?.name),
    user.role,
  )
  return {
    user,
    roles: roles.length ? roles : ['PATIENT'],
    patientId: user.patient?.id,
    doctorId: user.doctor?.id,
    pharmacyId: user.pharmacy?.id,
    labId: user.lab?.id,
  }
}

export function buildSessionClaims(
  identity: Identity,
  activeRole: AppRole,
  extra: Partial<SessionPayload> = {},
): Omit<SessionPayload, 'iat' | 'exp'> {
  // Identity claims are spread AFTER extra: a caller-supplied extra must
  // never override userId/role/roles/tv/mustChangePassword/profile ids
  // (extra is only for assistedBy/scope/familyMemberId/mfaAt/sid).
  // jti is stripped: signSession always mints a fresh one per token.
  const { jti: _jti, ...safeExtra } = extra as SessionPayload
  return {
    ...safeExtra,
    userId: identity.user.id,
    role: activeRole,
    roles: identity.roles,
    name: identity.user.name,
    email: identity.user.email,
    tv: identity.user.tokenVersion ?? 0,
    mustChangePassword: Boolean((identity.user as any).mustChangePassword),
    pharmacyId: identity.pharmacyId,
    doctorId: identity.doctorId,
    patientId: identity.patientId,
    labId: identity.labId,
  }
}

export interface IssuedSession {
  session: Omit<SessionPayload, 'iat' | 'exp'>
  token: string
  refresh: IssuedRefresh | null
  landing: Landing
}

/**
 * Issue a universal session: active role = requested (if held) else
 * last-used (if held) else primary; claims re-read from DB; refresh family
 * started (unless this is an assisted session, which never gets one).
 */
export async function issueUniversalSession(
  db: Db,
  identity: Identity,
  opts: {
    requestedRole?: string | null
    extra?: Partial<SessionPayload>
    withRefresh?: boolean
    expiresIn?: string
  } = {},
): Promise<IssuedSession> {
  const lastRole = opts.requestedRole ? null : await readLastRole(db, identity.user.id).catch(() => null)
  const landing = resolveLanding({
    roles: identity.roles,
    activeRole: opts.requestedRole,
    lastRole,
    primaryRole: identity.user.role,
  })
  // Refresh family first so the access JWT can carry sid = familyId:
  // logout denylists that sid and kills every access token of this
  // device session (audit C-H02).
  const refresh = opts.withRefresh === false ? null : await issueRefreshFamily(db, identity.user.id)
  const session = buildSessionClaims(identity, landing.role, {
    ...opts.extra,
    ...(refresh ? { sid: refresh.familyId } : {}),
  })
  const token = await signSession(session, opts.expiresIn ?? ACCESS_TTL)
  await writeLastRole(db, identity.user.id, landing.role).catch(() => {})
  return { session, token, refresh, landing }
}

export async function audit(
  db: Db,
  actorId: string | null,
  actorRole: string | null,
  action: string,
  resourceId?: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorId,
        actorRole,
        action,
        resourceType: 'UniversalLogin',
        resourceId: resourceId ?? actorId,
        metadata: metadata ? JSON.stringify(metadata) : null,
      },
    })
  } catch { /* audit is best-effort, never blocks auth */ }
}

// --- Assisted login grants -------------------------------------------------

export interface AssistedGrant {
  assistantId: string
  assistantRole: string
  patientUserId: string
  patientId: string
  scope: AssistedScope[]
  otpHash: string
  expiresAt: string
  attempts: number
  consumedAt: string | null
}

export async function createAssistedGrant(db: Db, grantId: string, grant: AssistedGrant): Promise<void> {
  await appendEvent(db, 'ASSISTED_OTP_ISSUED', 'AssistedLogin', grantId, grant, grant.assistantId)
}

export async function readAssistedGrant(db: Db, grantId: string): Promise<AssistedGrant | null> {
  return latestEvent<AssistedGrant>(db, 'AssistedLogin', grantId, ['ASSISTED_OTP_ISSUED', 'ASSISTED_OTP_UPDATED'])
}

export async function updateAssistedGrant(db: Db, grantId: string, grant: AssistedGrant): Promise<void> {
  await appendEvent(db, 'ASSISTED_OTP_UPDATED', 'AssistedLogin', grantId, grant, grant.assistantId)
}

export function newGrantId(): string {
  return crypto.randomBytes(16).toString('base64url')
}
