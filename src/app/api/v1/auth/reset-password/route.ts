import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { badRequest, fail, unauthorized } from '@/lib/api'
import { hashPassword, signSession, hashResetToken } from '@/lib/auth'
import { validateNewPassword } from '@/lib/admin-create-user'
import { revokeAllRefreshFamilies } from '@/lib/universal-login'
import { toSafeUser } from '@/lib/safe-user'
import { withAuthCookie } from '@/lib/auth-cookies'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, passwordSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

const bodySchema = z.object({
  token: z.string().max(512).nullable().optional(),
  newPassword: z.union([z.literal(''), passwordSchema]).nullable().optional(),
})

export const runtime = 'nodejs'

// POST /api/v1/auth/reset-password { token, newPassword }
// Security fix 2026-12-16:
//  * unified password policy (validateNewPassword, 8+ letter+digit);
//  * token consumed atomically (updateMany on token+expiry) — no replay race;
//  * tokenVersion bump + ALL refresh families revoked (stolen sessions die);
//  * INACTIVE accounts (pending/suspended) get NO auto-login session —
//    the password is reset, but login still waits for activation.
async function resetPasswordHandler(req: NextRequest) {
  try {
    const parsedBody = await parseBody(req, bodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const token = (body.token || '').toString()
    const newPassword = (body.newPassword || '').toString()
    if (!token) return badRequest('token required')
    const verdict = validateNewPassword(newPassword)
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, 400)

    const tokenHash = hashResetToken(token)
    const user = await db.user.findFirst({
      where: { passwordResetToken: tokenHash, passwordResetExpiry: { gt: new Date() } },
    })
    if (!user) return unauthorized('Invalid or expired reset token')

    const passwordHash = await hashPassword(newPassword)
    const consumed = await db.user.updateMany({
      where: { id: user.id, passwordResetToken: tokenHash, passwordResetExpiry: { gt: new Date() } },
      data: {
        passwordHash,
        passwordResetToken: null,
        passwordResetExpiry: null,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: { increment: 1 },
      } as any,
    })
    if (consumed.count !== 1) return unauthorized('Invalid or expired reset token')

    await revokeAllRefreshFamilies(db, user.id).catch(() => 0)
    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'PASSWORD_RESET',
        resourceType: 'User',
        resourceId: user.id,
      },
    }).catch(() => {})

    if (!user.active) {
      // No auto-login for inactive/pending/suspended accounts.
      return NextResponse.json({
        success: true,
        data: {
          ok: true,
          autoLogin: false,
          code: 'ACCOUNT_PENDING_VERIFICATION',
          message: 'Password reset. Your account is not active yet; you can log in once it is approved.',
        },
      })
    }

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
      data: { ok: true, autoLogin: true, session, user: toSafeUser(user as any) },
    })
    withAuthCookie(res, sessionToken)
    return res
  } catch (error) {
    log.error({ msg: 'auth/reset-password error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 5, windowSec: 60, name: 'reset-password', message: 'Too many password-reset attempts. Please wait a minute.' }, resetPasswordHandler))
