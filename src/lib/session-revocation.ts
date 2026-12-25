// Session revocation + device list (180-day Partition D).
//
// Auth is a 7-day JWT (src/lib/auth.ts) re-checked against the DB on
// every request. Revoke-all: a
// `tokenVersion` integer on User (schema proposal in parts/D). Every
// issued JWT carries `tv: <tokenVersion at issue>`; verification rejects
// tokens whose tv != current DB tokenVersion. "Revoke all sessions" =
// increment tokenVersion (one UPDATE, instant, no denylist to scan).
//
// Per-device revocation uses the existing UserDevice model plus proposed
// columns (revokedAt, userAgent, lastIp, tokenVersionAtIssue). A device
// row alone cannot kill a JWT (the token isn't bound to it), so the
// honest semantics are: revoking a device removes its push registration
// and marks it revoked; to kill that device's *session* immediately the
// integrator should bind `deviceId` into the JWT at login and check
// UserDevice.revokedAt in verify (documented in notes.md). Revoke-all
// works today-in-design via tokenVersion with no binding needed.
//
// INTEGRATOR WIRING (auth.ts/api.ts are shared — not edited here):
//   1. schema: User.tokenVersion Int @default(0); SessionPayload += tv?, deviceId?, mfaAt?
//   2. signSession callers pass tv = user.tokenVersion.
//   3. getSession() in src/lib/api.ts, after verifySession(), loads
//      user.tokenVersion (cache ~30s if needed) and rejects when
//      !isTokenVersionCurrent(session.tv, user.tokenVersion).
//      Cost: one indexed PK lookup per authenticated request.
//   4. Password reset / role change / admin force-logout also increment
//      tokenVersion (revokeAllSessions below).
// Legacy tokens without a tv claim: accepted ONLY while the user's
// tokenVersion is still 0 (never revoked); first revocation kills them.

export interface TokenVersionDecision {
  ok: boolean
  reason: 'current' | 'legacy_token_never_revoked' | 'revoked' | 'invalid'
}

export function isTokenVersionCurrent(
  claimTv: unknown,
  currentTokenVersion: number,
): TokenVersionDecision {
  if (!Number.isInteger(currentTokenVersion) || currentTokenVersion < 0) {
    return { ok: false, reason: 'invalid' } // fail closed on corrupt state
  }
  if (claimTv === undefined || claimTv === null) {
    return currentTokenVersion === 0
      ? { ok: true, reason: 'legacy_token_never_revoked' }
      : { ok: false, reason: 'revoked' }
  }
  if (!Number.isInteger(claimTv) || (claimTv as number) < 0) {
    return { ok: false, reason: 'invalid' }
  }
  return claimTv === currentTokenVersion
    ? { ok: true, reason: 'current' }
    : { ok: false, reason: 'revoked' }
}

/** Minimal structural type so this lib stays DB-free for unit tests. */
export interface RevocationDb {
  user: {
    update: (args: {
      where: { id: string }
      data: { tokenVersion: { increment: number } }
      select: { tokenVersion: true }
    }) => Promise<{ tokenVersion: number }>
  }
}

/**
 * Revoke every session for a user. Throws if the tokenVersion column
 * does not exist yet (pre-migration) — callers must surface that as
 * 503, never pretend revocation happened (fail-closed honesty).
 */
export async function revokeAllSessions(
  db: RevocationDb,
  userId: string,
): Promise<{ tokenVersion: number }> {
  const updated = await db.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  })
  return { tokenVersion: updated.tokenVersion }
}

export interface DeviceView {
  id: string
  deviceId: string | null
  deviceType: string | null
  lastActiveAt: string
  createdAt: string
  revokedAt: string | null
  /** Never expose fcmToken to clients — it is a push credential. */
  hasPushToken: boolean
}

export function toDeviceView(row: {
  id: string
  deviceId?: string | null
  deviceType?: string | null
  fcmToken?: string | null
  lastActiveAt: Date | string
  createdAt: Date | string
  revokedAt?: Date | string | null
}): DeviceView {
  const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v))
  return {
    id: row.id,
    deviceId: row.deviceId ?? null,
    deviceType: row.deviceType ?? null,
    lastActiveAt: iso(row.lastActiveAt),
    createdAt: iso(row.createdAt),
    revokedAt: row.revokedAt ? iso(row.revokedAt) : null,
    hasPushToken: Boolean(row.fcmToken),
  }
}

// ---------------------------------------------------------------------------
// Per-session logout denylist (audit C-H02)
//
// tokenVersion above is revoke-ALL. Normal logout must kill only THIS
// device session: every access JWT now carries a unique `jti`, and
// tokens minted alongside a refresh family also carry `sid` = that
// family id. Logout inserts denylist rows for both keys into
// RevokedAccessToken; getSession (src/lib/api.ts) rejects a token whose
// jti OR sid is listed (one indexed PK lookup, only when the claims are
// present). Denylisting sid also kills earlier access tokens of the
// same device (pre-refresh / pre-role-switch), not just the presented
// one. Rows expire with the token (exp claim) and are pruned
// opportunistically on logout. Legacy tokens without jti/sid cannot be
// denylisted — logout falls back to a tokenVersion bump for those.
// ---------------------------------------------------------------------------

export interface RevocableSessionClaims {
  userId: string
  jti?: unknown
  sid?: unknown
  exp?: unknown
}

/** Denylist keys for a session's claims; empty for legacy tokens. */
export function revokedAccessKeys(session: { jti?: unknown; sid?: unknown }): string[] {
  const keys: string[] = []
  if (typeof session.jti === 'string' && session.jti) keys.push(`jti:${session.jti}`)
  if (typeof session.sid === 'string' && session.sid) keys.push(`sid:${session.sid}`)
  return keys
}

/** Minimal structural type so this lib stays DB-free for unit tests. */
export interface AccessDenylistDb {
  revokedAccessToken: {
    findFirst: (args: {
      where: { id: { in: string[] }; expiresAt: { gt: Date } }
      select: { id: true }
    }) => Promise<{ id: string } | null>
    upsert: (args: {
      where: { id: string }
      create: { id: string; userId: string; expiresAt: Date }
      update: { expiresAt: Date }
    }) => Promise<unknown>
    deleteMany: (args: { where: { expiresAt: { lt: Date } } }) => Promise<unknown>
  }
}

/**
 * True when this token/session was denylisted at logout. Throws on DB
 * error — getSession treats any throw as deny (fail closed).
 */
export async function isAccessRevoked(
  db: AccessDenylistDb,
  session: { jti?: unknown; sid?: unknown },
  now: Date = new Date(),
): Promise<boolean> {
  const keys = revokedAccessKeys(session)
  if (!keys.length) return false
  const row = await db.revokedAccessToken.findFirst({
    where: { id: { in: keys }, expiresAt: { gt: now } },
    select: { id: true },
  })
  return Boolean(row)
}

/**
 * Denylist the presented access token + its whole device session.
 * Returns the keys written; [] means a legacy token with nothing to
 * denylist (caller must fall back to revokeAllSessions). Throws on DB
 * error so the caller can fall back / fail closed — never pretend the
 * token died when it did not.
 */
export async function revokeAccessSession(
  db: AccessDenylistDb,
  session: RevocableSessionClaims,
  now: Date = new Date(),
): Promise<string[]> {
  const keys = revokedAccessKeys(session)
  if (!keys.length) return []
  // Keep the row at least until the token itself expires; sid rows must
  // outlive every access token of the family, so floor at 8 days
  // (access TTL default 7d) even if this token is near expiry.
  const expMs = typeof session.exp === 'number' ? session.exp * 1000 : 0
  const expiresAt = new Date(Math.max(expMs, now.getTime() + 8 * 24 * 60 * 60 * 1000))
  for (const id of keys) {
    await db.revokedAccessToken.upsert({
      where: { id },
      create: { id, userId: session.userId, expiresAt },
      update: { expiresAt },
    })
  }
  // Opportunistic prune of expired rows (indexed on expiresAt).
  await db.revokedAccessToken.deleteMany({ where: { expiresAt: { lt: now } } }).catch(() => {})
  return keys
}
