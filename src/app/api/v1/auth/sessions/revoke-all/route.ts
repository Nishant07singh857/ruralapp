// POST /api/v1/auth/sessions/revoke-all — revoke EVERYTHING: all
// refresh families first (a retained refresh cookie would otherwise
// mint a fresh access JWT carrying the new tokenVersion), then
// increment User.tokenVersion to kill every access JWT issued before
// now. Fail-closed honesty: if either leg fails, returns 503 instead
// of pretending sessions were revoked. The caller's own session is
// revoked too — auth + refresh cookies are cleared on the response
// and the client must log in again.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, unauthorized, requireSession } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { revokeAllSessions } from '@/lib/session-revocation'
import { revokeAllRefreshFamilies } from '@/lib/universal-login'
import { clearAuthCookieResponse, clearRefreshCookie } from '@/lib/auth-cookies'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const dbx = db as any

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  try {
    // Refresh families first: any access token minted by a racing
    // rotation is then killed by the tokenVersion bump below.
    const refreshFamiliesRevoked = await revokeAllRefreshFamilies(db, session.userId)
    const { tokenVersion } = await revokeAllSessions(dbx, session.userId)
    try {
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'SESSIONS_REVOKED_ALL',
          resourceType: 'User',
          resourceId: session.userId,
          metadata: JSON.stringify({ tokenVersion, refreshFamiliesRevoked }),
        },
      })
    } catch { /* best-effort */ }
    const res = ok({
      revoked: true,
      tokenVersion,
      refreshFamiliesRevoked,
      note: 'All sessions including this one must log in again',
    })
    clearAuthCookieResponse(res)
    clearRefreshCookie(res)
    return res
  } catch {
    return fail(
      {
        code: 'NOT_CONFIGURED',
        message: 'Sessions were NOT fully revoked (refresh-family or tokenVersion revocation failed); please retry',
      },
      503,
    )
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 5, windowSec: 300, name: 'sessions-revoke-all' }, handler))
