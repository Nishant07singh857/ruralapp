import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { hashResetToken } from '@/lib/auth'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, emailSchema } from '@/lib/validation'
import { isEmailConfigured, sendEmail, resetLinkEmail } from '@/lib/email'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log, maskEmailForLog } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const forgotPasswordHandlerBodySchema = z.object({
  email: emailSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/auth/forgot-password
// Body: { email }
// Generates a reset token (valid for 30 min). Only its SHA-256 hash is
// stored, and the token/link is NEVER returned in the response. The
// response is identical whether or not the email exists.
// Delivery: Resend primary + Brevo fallback from noreply@nirvyatech.in
// (src/lib/email), env-gated fail-closed without keys. The generic
// response is kept for anti-enumeration either way, so the UI must say
// "if the email exists…" and never claim delivery. Email-OTP reset
// (send-otp purpose=reset) is also available. Patients who registered
// by phone can use phone OTP login instead.
// Rate limit: 5 per minute per IP (email-enumeration / reset-spam protection).
const GENERIC = { ok: true, message: 'If the email exists, a reset link has been sent.' }

async function forgotPasswordHandler(req: NextRequest) {
  try {
    const parsedBody = await parseBody(req, forgotPasswordHandlerBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const email = (body.email || '').toString().toLowerCase().trim()
    if (!email) return badRequest('email required')

    const user = await db.user.findUnique({ where: { email } })
    if (!user) return ok(GENERIC)

    const token = crypto.randomBytes(32).toString('hex')
    await db.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: hashResetToken(token),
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

    // Deliver via Resend -> Brevo fallback from noreply@nirvyatech.in.
    // Generic response either way (anti-enumeration); token never logged
    // outside the double-gated dev path, never in the response.
    const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin
    const resetUrl = `${origin}/reset-password?token=${token}`
    if (isEmailConfigured().any) {
      try {
        await sendEmail({ to: email, ...resetLinkEmail(resetUrl) })
      } catch (err) {
        log.error({ msg: '[forgot-password] Reset email delivery failed:', err: err instanceof Error ? err.message : 'unknown' })
      }
    } else if (process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_OTP_LOG === 'true') {
      console.log(`[dev-reset] to=${maskEmailForLog(email)} url=/reset-password?token=${token}`)
    } else if (process.env.NODE_ENV === 'production') {
      log.error({ msg: '[forgot-password] Email delivery not configured (RESEND_API_KEY/BREVO_API_KEY); link not delivered' })
    }

    return ok(GENERIC)
  } catch (error) {
    log.error({ msg: 'auth/forgot-password error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 15, windowSec: 60, name: 'forgot-password', account: { limit: 3, windowSec: 60, fields: ['email'] }, message: 'Too many password-reset requests. Please wait a minute.' }, forgotPasswordHandler))
