import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { logoutResponse } from '@/lib/auth-cookies'

export const runtime = 'nodejs'

// POST /api/v1/auth/logout — clears the auth cookie
export async function POST(req: NextRequest) {
  try {
    // Try to read session to log the event
    const { getSession } = await import('@/lib/api')
    const session = await getSession(req)
    if (session) {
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
    return logoutResponse()
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
