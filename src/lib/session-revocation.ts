// Session revocation + device list (180-day Partition D).
//
// Today auth is a stateless 7-day JWT (src/lib/auth.ts) — a stolen token
// cannot be revoked, and logout only clears the cookie. Fix: a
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
