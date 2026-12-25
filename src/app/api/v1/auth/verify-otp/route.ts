import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { verifyOtp, signSession, hashPassword } from '@/lib/auth'
import { withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { issueUniversalSession, loadIdentity, revokeAllRefreshFamilies } from '@/lib/universal-login'
import { validateNewPassword } from '@/lib/admin-create-user'
import { withRateLimit } from '@/lib/with-rate-limit'
import { toSafeUser } from '@/lib/safe-user'
import { normalizeIndianPhone, phoneLookupVariants } from '@/lib/messaging'
import { z } from 'zod'
import { normalizePreferredLanguage } from '@/lib/i18n/registry'
import { parseBody, emailSchema, otpSchema, passwordSchema, phoneStringSchema, pincodeSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const verifyOtpHandlerBodySchema = z.object({
  phone: z.union([z.literal(''), phoneStringSchema]).nullable().optional(),
  email: z.union([z.literal(''), emailSchema]).nullable().optional(),
  otp: otpSchema,
  purpose: z.enum(['register', 'login', 'reset']).nullable().optional(),
  newPassword: z.union([z.literal(''), passwordSchema]).nullable().optional(),
  name: shortTextSchema.nullable().optional(),
  preferredLanguage: scalarSchema.nullable().optional(),
  password: z.union([z.literal(''), passwordSchema]).nullable().optional(),
  city: shortTextSchema.nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/auth/verify-otp
// Body: { phone?, email?, otp, purpose, name?, password?, newPassword?,
//         preferredLanguage?, city?, pincode? }
//
// Phone purpose 'login' and 'register' are one unified flow: a new number
// (pending record from send-otp) is completed as a PATIENT with a patient
// profile; an existing number simply logs in. Response includes
// `needsProfile` (name still 'Pending') so the UI can collect the minimal
// name/language profile right after OTP (POST /auth/complete-profile).
//
// Protections: OTP expiry (email 10 min, phone 5 min), max 5 wrong attempts per issued OTP, one-time use (hash cleared on success)
// (counted in AuditLog since there is no attempts column — the OTP is
// invalidated on the 5th failure), 5 req/min/IP rate limit. Errors use
// code INVALID_OTP (not UNAUTHORIZED) so the client's session-expired
// interceptor does not fire for a wrong code.
const MAX_OTP_ATTEMPTS = 5
const OTP_TTL_MS = 10 * 60 * 1000 // email OTP 10 min (phone 5 min); window only bounds attempt counting

function invalidOtp(message = 'Invalid OTP. Please check the code and try again.') {
  return fail({ code: 'INVALID_OTP', message }, 401)
}

async function verifyOtpHandler(req: NextRequest) {
  const parsedBody = await parseBody(req, verifyOtpHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const rawPhone = (body.phone || '').toString().trim()
  const email = (body.email || '').toString().toLowerCase().trim()
  const otp = (body.otp || '').toString().trim()
  const purpose = (body.purpose || 'login').toString()

  if (!otp || (!rawPhone && !email)) return badRequest('otp + (phone or email) required')
  if (!/^\d{6}$/.test(otp)) return invalidOtp('Enter the 6-digit OTP.')
  if (!['register', 'login', 'reset'].includes(purpose)) return badRequest('invalid purpose')
  // Validate reset input BEFORE consuming the OTP (unified policy).
  if (purpose === 'reset') {
    const verdict = validateNewPassword((body.newPassword || '').toString())
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, 400)
  }

  let user = null as any
  if (rawPhone) {
    const phone = normalizeIndianPhone(rawPhone)
    if (!phone) return fail({ code: 'INVALID_PHONE', message: 'Enter a valid 10-digit Indian mobile number.' }, 400)
    user = await db.user.findFirst({ where: { phone: { in: phoneLookupVariants(phone.national) } } })
  } else {
    user = await db.user.findUnique({ where: { email } })
  }

  // OTP-signup set-password (audit C-H01): a NEW patient may set a
  // password here; it must meet the unified policy (8+ letter+digit).
  // Checked BEFORE the OTP is verified/consumed so a weak password
  // never burns the code. Existing users logging in are unaffected —
  // a password field from them is ignored, never set.
  const signupPassword = (body.password || '').toString()
  const willSetSignupPassword =
    purpose !== 'reset' && signupPassword.length > 0 &&
    user?.role === 'PATIENT' && (!user.isVerified || user.name === 'Pending')
  if (willSetSignupPassword) {
    const verdict = validateNewPassword(signupPassword)
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, 400)
  }

  if (!user || !user.otpHash) return invalidOtp('No pending OTP. Request a new OTP.')
  if (!user.active) return fail({ code: 'ACCOUNT_INACTIVE', message: 'This account is not active. Please contact support.' }, 403)
  if (!user.otpExpiry || user.otpExpiry < new Date()) {
    return fail({ code: 'OTP_EXPIRED', message: 'OTP expired. Request a new one.' }, 401)
  }
  // Phone login/register share the stored 'login' purpose; reset is strict.
  const purposeOk =
    purpose === 'reset' ? user.otpPurpose === 'reset' : user.otpPurpose === 'login' || user.otpPurpose === 'register'
  if (!purposeOk) return invalidOtp()

  // Attempt limit for this issued OTP (failures logged since it was issued).
  const issuedAfter = new Date(user.otpExpiry.getTime() - OTP_TTL_MS)
  const priorFailures = await db.auditLog.count({
    where: { actorId: user.id, action: 'OTP_VERIFY_FAILED', createdAt: { gte: issuedAfter } },
  })
  if (priorFailures >= MAX_OTP_ATTEMPTS) {
    await db.user.update({ where: { id: user.id }, data: { otpHash: null, otpExpiry: null, otpPurpose: null } })
    return fail({ code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Request a new OTP.' }, 429)
  }

  const valid = await verifyOtp(otp, user.otpHash)
  if (!valid) {
    await db.auditLog
      .create({
        data: { actorId: user.id, actorRole: user.role, action: 'OTP_VERIFY_FAILED', resourceType: 'User', resourceId: user.id },
      })
      .catch(() => {})
    if (priorFailures + 1 >= MAX_OTP_ATTEMPTS) {
      await db.user.update({ where: { id: user.id }, data: { otpHash: null, otpExpiry: null, otpPurpose: null } })
      return fail({ code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Request a new OTP.' }, 429)
    }
    return invalidOtp()
  }

  const isNewPatient = user.role === 'PATIENT' && (!user.isVerified || user.name === 'Pending')
  const name = (body.name || '').toString().trim()
  const preferredLanguage = normalizePreferredLanguage(body.preferredLanguage)

  const update: any = {
    otpHash: null,
    otpExpiry: null,
    otpPurpose: null,
    isVerified: true,
    lastLoginAt: new Date(),
    failedLoginAttempts: 0,
    lockedUntil: null,
  }
  if (name) update.name = name
  if (preferredLanguage) update.preferredLanguage = preferredLanguage
  if (purpose === 'reset') {
    update.passwordHash = await hashPassword((body.newPassword || '').toString())
    // Revoke every existing session: access JWTs via tokenVersion, and
    // refresh families below (a retained refresh cookie must not mint a
    // fresh session after a reset).
    update.tokenVersion = { increment: 1 }
    update.mustChangePassword = false
  } else if (willSetSignupPassword && isNewPatient) {
    update.passwordHash = await hashPassword(signupPassword)
  }
  if (user.email.endsWith('@pending.local') && email && !email.endsWith('@pending.local')) {
    update.email = email
  }
  await db.user.update({ where: { id: user.id }, data: update })

  if (purpose === 'reset') {
    await revokeAllRefreshFamilies(db, user.id).catch(() => 0)
    return ok({ ok: true, message: 'Password reset successfully. Please log in.' })
  }

  // New phone patient: create the minimal patient profile + Self member.
  if (user.role === 'PATIENT') {
    const patient = await db.patient.findUnique({ where: { userId: user.id } })
    if (!patient) {
      const newPatient = await db.patient.create({
        data: { userId: user.id, city: body.city || null, pincode: body.pincode || null },
      })
      await db.familyMember.create({
        data: { patientId: newPatient.id, name: name || user.name, relationship: 'Self' },
      })
    }
  }

  const refreshedUser = await db.user.findUnique({
    where: { id: user.id },
    include: { patient: true, doctor: true, pharmacy: true, lab: true },
  })
  // Universal login: one OTP identity, every held role in the claims,
  // active role = last-used (server record) so the app opens directly in
  // that role's home; long-lived rotating refresh cookie for own device.
  const identity = await loadIdentity(db, refreshedUser!.id)
  const issued = identity ? await issueUniversalSession(db, identity) : null
  const session = issued?.session ?? {
    tv: (refreshedUser! as any).tokenVersion ?? 0,
    userId: refreshedUser!.id,
    role: refreshedUser!.role,
    name: refreshedUser!.name,
    email: refreshedUser!.email,
    pharmacyId: refreshedUser!.pharmacy?.id,
    doctorId: refreshedUser!.doctor?.id,
    patientId: refreshedUser!.patient?.id,
    labId: refreshedUser!.lab?.id,
    mustChangePassword: Boolean((refreshedUser as any).mustChangePassword),
  }
  const token = issued?.token ?? (await signSession(session as any))
  const needsProfile = !refreshedUser!.name || refreshedUser!.name === 'Pending'
  const res = NextResponse.json({
    success: true,
    data: {
      ok: true, session, user: toSafeUser(refreshedUser as any), isNewUser: isNewPatient, needsProfile,
      roles: identity?.roles ?? [refreshedUser!.role],
      mustChangePassword: Boolean((refreshedUser as any).mustChangePassword),
      landing: issued ? { role: issued.landing.role, path: issued.landing.path, view: issued.landing.view } : null,
    },
  })
  withAuthCookie(res, token)
  if (issued?.refresh) withRefreshCookie(res, issued.refresh.token)

  await db.auditLog
    .create({
      data: {
        actorId: user.id,
        actorRole: refreshedUser!.role,
        action: isNewPatient ? 'OTP_REGISTER' : 'OTP_LOGIN',
        resourceType: 'User',
        resourceId: user.id,
      },
    })
    .catch(() => {})

  return res
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 30, windowSec: 60, name: 'verify-otp', account: { limit: 5, windowSec: 60, fields: ['phone', 'email'] }, message: 'Too many OTP verification attempts. Please wait a minute.' }, verifyOtpHandler))
