import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifySession, TOKEN_COOKIE_NAME } from '@/lib/auth'
import { clearAuthCookieResponse, clearRefreshCookie, logoutResponse, readCookie } from '@/lib/auth-cookies'
import { REFRESH_COOKIE_NAME, revokeAllRefreshFamilies, revokeRefreshFamily } from '@/lib/universal-login'
import { revokeAccessSession, revokeAllSessions } from '@/lib/session-revocation'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// POST /api/v1/auth/logout — ends THIS device session server-side:
//  1. the presented access JWT (jti) and every access token of this
//     device session (sid = refresh family) are denylisted, so the
//     7-day JWT stops working immediately (audit C-H02) — other
//     devices keep their sessions;
//  2. this device's refresh family is revoked;
//  3. cookies are cleared and push is unregistered.
// Legacy tokens without jti/sid cannot be denylisted, so they fall
// back to a full revoke-all (every refresh family + tokenVersion
// bump) — the only way to kill them, since a retained refresh cookie
// on any device would otherwise mint a fresh JWT. If revocation cannot be recorded at all, the response is a
// 500 (cookies still cleared): never pretend the token died.
async function POSTHandler(req: NextRequest) {
  // No-input action. The body is validated for shape, but a malformed
  // body must NEVER block logout/cookie clearing, so the result is
  // deliberately not gated on.
  await parseBody(req, emptyBodySchema).catch(() => null)
  try {
    // Signature-verified claims are enough to denylist our own token,
    // even when getSession would already deny it (role revoked,
    // must-change-password, already denylisted).
    const claims = await verifySession(readCookie(req, TOKEN_COOKIE_NAME) || '').catch(() => null)
    let accessRevoked = !claims // no token presented = nothing to kill
    if (claims) {
      try {
        const keys = await revokeAccessSession(db as never, claims)
        if (keys.length) {
          accessRevoked = true
        } else {
          // Legacy token (no jti/sid): full revoke-all is the only
          // kill — refresh families first, then the epoch bump.
          await revokeAllRefreshFamilies(db, claims.userId)
          await revokeAllSessions(db as never, claims.userId)
          accessRevoked = true
        }
      } catch {
        // Denylist write failed (e.g. migration not applied yet):
        // fall back to full revoke-all before giving up.
        try {
          await revokeAllRefreshFamilies(db, claims.userId)
          await revokeAllSessions(db as never, claims.userId)
          accessRevoked = true
        } catch { /* accessRevoked stays false -> 500 below */ }
      }
    }

    const actor = claims
    if (actor) {
      // HIGH 25: logout unregisters push server-side too, so a shared
      // phone stops receiving this user's notifications even if the
      // client-side FCM deleteToken failed/was skipped.
      await db.user.update({ where: { id: actor.userId }, data: { fcmToken: null } }).catch(() => {})
      await db.auditLog.create({
        data: {
          actorId: actor.userId,
          actorRole: actor.role,
          action: 'LOGOUT',
          resourceType: 'User',
          resourceId: actor.userId,
        },
      }).catch(() => {})
    }
    // Revoke this device's refresh family so logout really ends the
    // long-lived session (other devices keep theirs; revoke-all exists).
    await revokeRefreshFamily(db, readCookie(req, REFRESH_COOKIE_NAME)).catch(() => {})
    if (!accessRevoked) {
      const res = NextResponse.json(
        { success: false, error: { code: 'LOGOUT_REVOCATION_FAILED', message: 'Could not revoke this session server-side. Please try again.' } },
        { status: 500 },
      )
      // Still clear cookies locally even though server revocation failed.
      clearAuthCookieResponse(res)
      clearRefreshCookie(res)
      return res
    }
    const res = logoutResponse()
    clearRefreshCookie(res)
    return res
  } catch (error) {
    log.error({ msg: 'auth/logout error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
