import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { clearRefreshCookie, logoutResponse, readCookie } from '@/lib/auth-cookies'
import { REFRESH_COOKIE_NAME, revokeRefreshFamily } from '@/lib/universal-login'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// POST /api/v1/auth/logout — clears the auth cookie
async function POSTHandler(req: NextRequest) {
  // No-input action. The body is validated for shape, but a malformed
  // body must NEVER block logout/cookie clearing, so the result is
  // deliberately not gated on.
  await parseBody(req, emptyBodySchema).catch(() => null)
  try {
    // Try to read session to log the event
    const { getSession } = await import('@/lib/api')
    const session = await getSession(req)
    if (session) {
      // HIGH 25: logout unregisters push server-side too, so a shared
      // phone stops receiving this user's notifications even if the
      // client-side FCM deleteToken failed/was skipped.
      await db.user.update({ where: { id: session.userId }, data: { fcmToken: null } }).catch(() => {})
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'LOGOUT',
          resourceType: 'User',
          resourceId: session.userId,
        },
      })
    }
    // Revoke this device's refresh family so logout really ends the
    // long-lived session (other devices keep theirs; revoke-all exists).
    await revokeRefreshFamily(db, readCookie(req, REFRESH_COOKIE_NAME)).catch(() => {})
    const res = logoutResponse()
    clearRefreshCookie(res)
    return res
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
