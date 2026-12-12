import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { generateToken } from '@/lib/auth'
import { withRateLimit } from '@/lib/with-rate-limit'

export const runtime = 'nodejs'

// POST /api/v1/auth/forgot-password
// Body: { email }
// Generates a reset token (valid for 30 min) and returns it.
// In production: send via email (need SMTP). For demo, we return the token directly.
// User should change this to send email when SMTP is configured.
// Rate limit: 5 per minute per IP (email-enumeration / reset-spam protection).
async function forgotPasswordHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({} as any))
    const email = (body.email || '').toString().toLowerCase().trim()
    if (!email) return badRequest('email required')

    const user = await db.user.findUnique({ where: { email } })
    if (!user) {
      // Don't reveal whether email exists
      return ok({ ok: true, message: 'If the email exists, a reset link has been sent.' })
    }

    const token = generateToken(32)
    await db.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: token,
        passwordResetExpiry: new Date(Date.now() + 30 * 60 * 1000),
      },
    })

    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'PASSWORD_RESET_REQUESTED',
        resourceType: 'User',
        resourceId: user.id,
      },
    })

    // TODO: send email with link `${origin}/reset-password?token=${token}` when SMTP configured
    // For MVP, return the token so the user can use it via the reset-password endpoint
    return ok({
      ok: true,
      message: 'If the email exists, a reset link has been sent.',
      // Demo only — remove in production once SMTP is set up:
      resetToken: token,
      resetUrl: `/reset-password?token=${token}`,
    })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withRateLimit({ limit: 5, windowSec: 60, name: 'forgot-password', message: 'Too many password-reset requests. Please wait a minute.' }, forgotPasswordHandler)
