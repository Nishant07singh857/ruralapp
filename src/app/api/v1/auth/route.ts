import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, unauthorized } from '@/lib/api'
import { validateNewPassword } from '@/lib/admin-create-user'
import { hashPassword, signSession, generateOtp, hashOtp } from '@/lib/auth'
import { isEmailConfigured, sendEmail, otpEmail } from '@/lib/email'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { generateToken } from '@/lib/auth'
import { withRateLimit } from '@/lib/with-rate-limit'
import { toSafeUser } from '@/lib/safe-user'
import { z } from 'zod'
import { normalizePreferredLanguage } from '@/lib/i18n/registry'
import { parseBody, emailSchema, latitudeSchema, longitudeSchema, passwordSchema, phoneStringSchema, pincodeSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'
import { consumeOtpEmailDailyCap, consumeOtpIpDailyCap, DailyCapExceededError } from '@/lib/otp-cost-cap'
import { clientIp } from '@/lib/client-ip'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const registerHandlerBodySchema = z.object({
  email: emailSchema,
  name: shortTextSchema.min(1),
  phone: phoneStringSchema,
  password: passwordSchema,
  preferredLanguage: scalarSchema.nullable().optional(),
  city: shortTextSchema.nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
  state: shortTextSchema.nullable().optional(),
  address: z.string().max(10000).nullable().optional(),
  latitude: latitudeSchema.nullable().optional(),
  longitude: longitudeSchema.nullable().optional(),
  gender: z.string().trim().max(100).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/auth/register — create a patient account with real bcrypt-hashed password
// Rate limit: 3 per minute per IP.
async function registerHandler(req: NextRequest) {
  try {
    const parsedBody = await parseBody(req, registerHandlerBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const email = (body.email || '').toString().toLowerCase().trim()
    const name = (body.name || '').toString().trim()
    const phone = (body.phone || '').toString().trim()
    const password = (body.password || '').toString()
    const preferredLanguage = normalizePreferredLanguage(body.preferredLanguage) ?? 'hi'

    if (!email || !name || !phone) return badRequest('email, name, and phone are required')
    // Unified policy (audit C-H01): 8+ chars, letter + digit — same as reset.
    const passwordVerdict = validateNewPassword(password)
    if (!passwordVerdict.ok) return fail({ code: passwordVerdict.code, message: passwordVerdict.message }, 400)

    const existing = await db.user.findUnique({ where: { email } })
    if (existing) return badRequest('Account with that email already exists')

    const existingPhone = await db.user.findUnique({ where: { phone } })
    if (existingPhone) return badRequest('Phone number already registered')

    const passwordHash = await hashPassword(password)
    // 12-char crypto-random referral code (generateToken uses
    // crypto.randomInt), matching referrals POST — not predictable.
    const referralCode = generateToken(12)

    const user = await db.user.create({
      data: {
        email,
        name,
        phone,
        role: 'PATIENT',
        passwordHash,
        preferredLanguage,
      },
      include: { patient: true, doctor: true, pharmacy: true },
    })

    const patient = await db.patient.create({
      data: {
        userId: user.id,
        city: body.city || null,
        pincode: body.pincode || null,
        state: body.state || null,
        address: body.address || null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        gender: body.gender || null,
      },
    })

    // Self family member
    await db.familyMember.create({
      data: { patientId: patient.id, name, relationship: 'Self' },
    })

    // Create referral record (so user can invite others)
    await db.referral.create({
      data: {
        code: referralCode,
        referrerId: user.id,
      },
    })

    const session = {
    tv: (user as any).tokenVersion ?? 0,
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      patientId: patient.id,
    }
    // Signup-confirm email OTP (own code, hashed, 10-min expiry) via
    // Resend -> Brevo from noreply@nirvyatech.in. Best-effort: account
    // creation never fails on email; response honestly reports whether
    // the confirmation code was sent. Verify via POST /auth/verify-otp
    // { email, otp, purpose: 'register' } — marks isVerified.
    let emailConfirmationSent = false
    if (isEmailConfigured().any) {
      try {
        // Daily cost caps (audit C-H04): the register confirmation OTP
        // consumes the same per-IP + per-recipient + global email
        // buckets as send-otp — registering fresh addresses in a loop
        // must not burn the email budget. Cap hit = no OTP stored or
        // sent, honestly reported as emailConfirmationSent=false; the
        // account itself is already created and can request a code
        // via send-otp tomorrow / after the window.
        await consumeOtpIpDailyCap(clientIp(req.headers))
        await consumeOtpEmailDailyCap(email)
        const otp = generateOtp()
        await db.user.update({
          where: { id: user.id },
          data: { otpHash: await hashOtp(otp), otpExpiry: new Date(Date.now() + 10 * 60 * 1000), otpPurpose: 'register' },
        })
        await sendEmail({ to: email, ...otpEmail('register', otp, 10) })
        emailConfirmationSent = true
      } catch (err) {
        await db.user.update({ where: { id: user.id }, data: { otpHash: null, otpExpiry: null, otpPurpose: null } }).catch(() => {})
        if (err instanceof DailyCapExceededError) {
          log.error({ msg: '[register] Confirmation email skipped: daily OTP cap reached', scope: err.scope })
        } else {
          log.error({ msg: '[register] Confirmation email failed:', err: err instanceof Error ? err.message : 'unknown' })
        }
      }
    }

    const token = await signSession(session)
    const res = NextResponse.json({ success: true, data: { session, user: toSafeUser(user as any), emailConfirmationSent } })
    withAuthCookie(res, token)

    // Audit
    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'REGISTER',
        resourceType: 'User',
        resourceId: user.id,
      },
    })

    return res
  } catch (error) {
    log.error({ msg: 'auth error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 3, windowSec: 60, name: 'register', message: 'Too many registration attempts. Please wait a minute.' }, registerHandler))

// GET /api/v1/auth/session — fetch current session user from JWT cookie
async function GETHandler(req: NextRequest) {
  try {
    // Use async getSession (checks JWT cookie first, falls back to header)
    const { getSession } = await import('@/lib/api')
    const session = await getSession(req)
    if (!session) return ok({ user: null })
    const user = await db.user.findUnique({
      where: { id: session.userId },
      include: { patient: true, doctor: true, pharmacy: true },
    })
    if (!user) return ok({ user: null })
    return ok({ user: toSafeUser(user as any), session })
  } catch (error) {
    log.error({ msg: 'auth error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
