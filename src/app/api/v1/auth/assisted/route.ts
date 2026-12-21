import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { fail, ok, unauthorized, requireSession } from '@/lib/api'
import { withAuthCookie } from '@/lib/auth-cookies'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { generateOtp, hashOtp, signSession, verifyOtp } from '@/lib/auth'
import { isMessagingConfigured, normalizeIndianPhone, phoneLookupVariants, sendOtpSms } from '@/lib/messaging'
import {
  ASSISTED_INITIATOR_ROLES, ASSISTED_OTP_MAX_ATTEMPTS, ASSISTED_OTP_TTL_SEC, ASSISTED_SCOPES,
  ASSISTED_TTL_SEC, audit, buildSessionClaims, createAssistedGrant, loadIdentity, newGrantId,
  readAssistedGrant, updateAssistedGrant, type AssistedScope,
} from '@/lib/universal-login'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// POST /api/v1/auth/assisted
//   { action:'initiate', patientPhone, scope? }  (assistant signed in)
//   { action:'verify', grantId, otp }            (same assistant)
// Assisted login: family / ASHA / pharmacy staff initiates, the OTP goes
// to the PATIENT'S OWN phone, and the patient reading it out is the
// consent. Verify issues a SHORT (30-min), SCOPED session (order medicine /
// book appointment / view requests only — enforced in getSession) that
// carries assistedBy; it is never a full patient session, gets no refresh
// token, and cannot switch role/family/PIN or open records. Every step is
// audit-logged. OTP is hash-stored, single-use, 5 attempts, never returned.
// Fail-closed when SMS is not configured (dev-log double-gate like send-otp).
const bodySchema = z.object({
  action: z.enum(['initiate', 'verify']),
  patientPhone: z.string().trim().max(20).optional(),
  scope: z.array(z.enum(ASSISTED_SCOPES)).max(3).optional(),
  grantId: z.string().trim().max(64).optional(),
  otp: z.string().trim().max(6).optional(),
  lang: z.string().trim().max(5).optional(),
})

function devOtpLogEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_OTP_LOG === 'true'
}

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  if (session.assistedBy) return fail({ code: 'ASSISTED_SCOPE', message: 'An assisted session cannot start another assisted login.' }, 403)
  if (!(ASSISTED_INITIATOR_ROLES as readonly string[]).includes(session.role)) {
    return fail({ code: 'ASSISTED_NOT_ALLOWED', message: 'Only family, ASHA workers and pharmacy staff can start assisted login.' }, 403)
  }
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  if (body.action === 'initiate') {
    const phone = normalizeIndianPhone(body.patientPhone || '')
    if (!phone) return fail({ code: 'INVALID_PHONE', message: 'Enter a valid 10-digit Indian mobile number.' }, 400)
    // The assistant cannot assist themselves into a scoped session.
    const patientUser = await db.user.findFirst({
      where: { phone: { in: phoneLookupVariants(phone.national) } },
      include: { patient: { select: { id: true } } },
    })
    // Enumeration-safe: same response whether or not the number exists;
    // an OTP is only actually sent for a real, active patient account.
    const generic = ok({
      ok: true,
      message: 'If this number has an account, an OTP has been sent to the patient phone.',
      expiresInSec: ASSISTED_OTP_TTL_SEC,
    })
    if (!patientUser || !patientUser.active || !patientUser.patient || patientUser.id === session.userId) {
      return generic
    }
    const smsConfigured = isMessagingConfigured().sms
    if (!smsConfigured && !devOtpLogEnabled()) {
      return fail(
        { code: 'OTP_DELIVERY_NOT_CONFIGURED', message: 'OTP SMS service is not available right now. Please try again later.' },
        503,
      )
    }
    const scope: AssistedScope[] = body.scope?.length ? [...new Set(body.scope)] : [...ASSISTED_SCOPES]
    const otp = generateOtp()
    const grantId = newGrantId()
    await createAssistedGrant(db, grantId, {
      assistantId: session.userId,
      assistantRole: session.role,
      patientUserId: patientUser.id,
      patientId: patientUser.patient.id,
      scope,
      otpHash: await hashOtp(otp),
      expiresAt: new Date(Date.now() + ASSISTED_OTP_TTL_SEC * 1000).toISOString(),
      attempts: 0,
      consumedAt: null,
    })
    try {
      if (smsConfigured) await sendOtpSms(phone.national, otp, body.lang || 'hi')
      else if (devOtpLogEnabled()) console.log(`[dev-otp] assisted-login to=${phone.masked} otp=${otp}`)
    } catch {
      return fail({ code: 'OTP_DELIVERY_FAILED', message: 'We could not send the OTP SMS. Please check the number and try again.' }, 502)
    }
    await audit(db, session.userId, session.role, 'ASSISTED_LOGIN_INITIATED', patientUser.id, { scope })
    return ok({
      ok: true,
      grantId,
      message: 'OTP sent to the patient phone. Ask the patient to read it out.',
      expiresInSec: ASSISTED_OTP_TTL_SEC,
      phone: phone.masked,
      scope,
    })
  }

  // verify
  if (!body.grantId || !body.otp || !/^\d{6}$/.test(body.otp)) {
    return fail({ code: 'INVALID_OTP', message: 'Enter the 6-digit OTP from the patient phone.' }, 401)
  }
  const grant = await readAssistedGrant(db, body.grantId)
  const invalid = () => fail({ code: 'INVALID_OTP', message: 'Wrong or expired OTP. Please start again.' }, 401)
  if (!grant || grant.assistantId !== session.userId) return invalid()
  if (grant.consumedAt || new Date(grant.expiresAt).getTime() <= Date.now()) return invalid()
  if (grant.attempts >= ASSISTED_OTP_MAX_ATTEMPTS) {
    return fail({ code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Start a new assisted login.' }, 429)
  }
  const valid = await verifyOtp(body.otp, grant.otpHash)
  if (!valid) {
    const attempts = grant.attempts + 1
    await updateAssistedGrant(db, body.grantId, { ...grant, attempts })
    await audit(db, session.userId, session.role, 'ASSISTED_LOGIN_OTP_FAILED', grant.patientUserId, { attempts })
    return attempts >= ASSISTED_OTP_MAX_ATTEMPTS
      ? fail({ code: 'OTP_TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Start a new assisted login.' }, 429)
      : invalid()
  }
  await updateAssistedGrant(db, body.grantId, { ...grant, consumedAt: new Date().toISOString() })

  const identity = await loadIdentity(db, grant.patientUserId)
  if (!identity) return invalid()
  // Scoped session AS the patient for the allowlisted actions only.
  const claims = buildSessionClaims(identity, 'PATIENT', {
    assistedBy: session.userId,
    scope: grant.scope,
  })
  const token = await signSession(claims, `${ASSISTED_TTL_SEC}s`)
  await audit(db, session.userId, session.role, 'ASSISTED_LOGIN_GRANTED', grant.patientUserId, { scope: grant.scope })
  await audit(db, grant.patientUserId, 'PATIENT', 'ASSISTED_LOGIN_CONSENTED', grant.patientUserId, {
    assistantId: session.userId, scope: grant.scope,
  })
  const res = NextResponse.json({
    success: true,
    data: {
      session: claims,
      assisted: { assistedBy: session.userId, scope: grant.scope, expiresInSec: ASSISTED_TTL_SEC },
      landing: { role: 'PATIENT', path: '/app', view: 'home' },
    },
  })
  withAuthCookie(res, token, ASSISTED_TTL_SEC)
  return res
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 10, windowSec: 300, name: 'assisted-login' }, handler))
