import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { hashPassword, signSession, hashResetToken } from '@/lib/auth'
import { toSafeUser } from '@/lib/safe-user'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, passwordSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const resetPasswordHandlerBodySchema = z.object({
  token: z.string().max(4096).nullable().optional(),
  newPassword: z.union([z.literal(''), passwordSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/auth/reset-password
// Body: { token, newPassword }
// Rate limit: 5 per minute per IP (token brute-force protection).
async function resetPasswordHandler(req: NextRequest) {
  try {
    const parsedBody = await parseBody(req, resetPasswordHandlerBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const token = (body.token || '').toString()
    const newPassword = (body.newPassword || '').toString()
    if (!token || newPassword.length < 4) return badRequest('token and newPassword (4+ chars) required')

    const user = await db.user.findFirst({
      where: {
        passwordResetToken: hashResetToken(token),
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
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      } as any,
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
      tv: ((user as any).tokenVersion ?? 0) + 1,
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
    }
    const sessionToken = await signSession(session)
    const res = NextResponse.json({
      success: true,
      data: { ok: true, session, user: toSafeUser(user as any) },
    })
    withAuthCookie(res, sessionToken)
    return res
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withRateLimit({ failClosed: true, limit: 5, windowSec: 60, name: 'reset-password', message: 'Too many password-reset attempts. Please wait a minute.' }, resetPasswordHandler)
