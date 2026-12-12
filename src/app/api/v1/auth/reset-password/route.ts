import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { hashPassword, signSession } from '@/lib/auth'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { withRateLimit } from '@/lib/with-rate-limit'

export const runtime = 'nodejs'

// POST /api/v1/auth/reset-password
// Body: { token, newPassword }
// Rate limit: 5 per minute per IP (token brute-force protection).
async function resetPasswordHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({} as any))
    const token = (body.token || '').toString()
    const newPassword = (body.newPassword || '').toString()
    if (!token || newPassword.length < 4) return badRequest('token and newPassword (4+ chars) required')

    const user = await db.user.findFirst({
      where: {
        passwordResetToken: token,
        passwordResetExpiry: { gt: new Date() },
      },
    })
    if (!user) return unauthorized('Invalid or expired reset token')

    const passwordHash = await hashPassword(newPassword)
    await db.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        passwordResetToken: null,
        passwordResetExpiry: null,
      },
    })

    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'PASSWORD_RESET',
        resourceType: 'User',
        resourceId: user.id,
      },
    })

    // Auto-login: issue new session token
    const session = {
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
    }
    const sessionToken = await signSession(session)
    const res = NextResponse.json({
      success: true,
      data: { ok: true, session, user: { id: user.id, name: user.name, email: user.email, role: user.role } },
    })
    withAuthCookie(res, sessionToken)
    return res
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withRateLimit({ limit: 5, windowSec: 60, name: 'reset-password', message: 'Too many password-reset attempts. Please wait a minute.' }, resetPasswordHandler)
