import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { clearRefreshCookie, logoutResponse, readCookie } from '@/lib/auth-cookies'
import { REFRESH_COOKIE_NAME, revokeRefreshFamily } from '@/lib/universal-login'

export const runtime = 'nodejs'

// POST /api/v1/auth/logout — clears the auth cookie
export async function POST(req: NextRequest) {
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
