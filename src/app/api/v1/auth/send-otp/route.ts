import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { generateOtp, hashOtp } from '@/lib/auth'
import { withRateLimit } from '@/lib/with-rate-limit'

export const runtime = 'nodejs'

// POST /api/v1/auth/send-otp
// Body: { phone?, email?, purpose: 'register'|'login'|'reset' }
// Generates a 6-digit OTP, stores its hash, returns (for demo) the OTP.
// In production: send via SMS (Twilio/MSG91) or email (Nodemailer).
// Rate limit: 3 per minute per IP.
async function sendOtpHandler(req: NextRequest) {
  const body = await req.json().catch(() => ({} as any))
  const phone = (body.phone || '').toString().trim()
  const email = (body.email || '').toString().toLowerCase().trim()
  const purpose = (body.purpose || 'register').toString()

  if (!phone && !email) return badRequest('phone or email required')

  let user = null as any
  if (email) user = await db.user.findUnique({ where: { email } })
  else if (phone) user = await db.user.findUnique({ where: { phone } })

  // For register: user should not exist
  if (purpose === 'register' && user) return badRequest('Account already exists. Log in instead.')
  // For login/reset: user should exist
  if ((purpose === 'login' || purpose === 'reset') && !user) return badRequest('No account found.')

  // Account-level OTP throttle (DB-based)
  if (user?.otpExpiry && user.otpExpiry > new Date(Date.now() + 4 * 60 * 1000)) {
    return badRequest('Please wait 30 seconds before requesting another OTP.')
  }

  const otp = generateOtp()
  const otpHash = await hashOtp(otp)
  const otpExpiry = new Date(Date.now() + 5 * 60 * 1000) // 5 min

  if (user) {
    await db.user.update({
      where: { id: user.id },
      data: { otpHash, otpExpiry, otpPurpose: purpose },
    })
  } else {
    // For register: create a pending user record (no password yet)
    const newUser = await db.user.create({
      data: {
        email: email || `${phone}@pending.local`,
        phone: phone || null,
        name: 'Pending',
        role: 'PATIENT',
        otpHash,
        otpExpiry,
        otpPurpose: purpose,
        isVerified: false,
      },
    })
    user = newUser
  }

  // TODO: send OTP via SMS/email gateway when configured
  // For demo: return the OTP so the user can use it
  return ok({
    ok: true,
    message: `OTP sent to ${phone || email}`,
    // Demo only — remove in production:
    otp,
    expiresInSec: 300,
  })
}

export const POST = withRateLimit({ limit: 3, windowSec: 60, name: 'send-otp', message: 'Too many OTP requests. Please wait a minute.' }, sendOtpHandler)
