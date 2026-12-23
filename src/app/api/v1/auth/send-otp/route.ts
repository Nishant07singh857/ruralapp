import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { generateOtp, hashOtp } from '@/lib/auth'
import { withRateLimit } from '@/lib/with-rate-limit'
import {
  isMessagingConfigured,
  normalizeIndianPhone,
  phoneLookupVariants,
  sendOtpSms,
  MessagingNotConfigured,
  DailyCapExceededError,
} from '@/lib/messaging'
import { consumeOtpEmailDailyCap, consumeOtpIpDailyCap } from '@/lib/otp-cost-cap'
import { clientIp } from '@/lib/client-ip'
import { z } from 'zod'
import { normalizePreferredLanguage } from '@/lib/i18n/registry'
import { parseBody, emailSchema, phoneStringSchema, scalarSchema } from '@/lib/validation'
import { isEmailConfigured, sendEmail, otpEmail, EmailNotConfigured } from '@/lib/email'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log, maskEmailForLog } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const sendOtpHandlerBodySchema = z.object({
  phone: z.union([z.literal(''), phoneStringSchema]).nullable().optional(),
  email: z.union([z.literal(''), emailSchema]).nullable().optional(),
  purpose: z.enum(['register', 'login', 'reset']).nullable().optional(),
  lang: scalarSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/auth/send-otp
// Body: { phone?, email?, purpose: 'register'|'login'|'reset', lang? }
//
// Phone flow is unified login/register: a new number gets a pending
// PATIENT record, an existing number logs in. The OTP is delivered via
// MSG91 SMS (src/lib/messaging) and is NEVER returned in the response.
//
// FAIL-CLOSED / HONEST ERRORS: if SMS is not configured (no MSG91 keys)
// we return 503 OTP_DELIVERY_NOT_CONFIGURED *before* creating any OTP or
// pending user, and if the provider rejects the send we clear the stored
// OTP and return 502. We never claim "OTP sent" when it was not. The one
// exception is local dev: NODE_ENV!=production + ALLOW_DEV_OTP_LOG=true
// logs the code to the server console instead of sending SMS.
// Email OTP: our own 6-digit code, bcrypt-hashed in DB, 10-min expiry,
// sent from noreply@nirvyatech.in via Resend with Brevo fallback
// (src/lib/email). Fail-closed 503 when no provider key is configured.
// Rate limit: 3 per minute per IP + 60s per-number resend cooldown.
const OTP_TTL_SEC = 300
const RESEND_COOLDOWN_SEC = 60

function devOtpLogEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_OTP_LOG === 'true'
}

function deliveryNotConfigured() {
  return fail(
    {
      code: 'OTP_DELIVERY_NOT_CONFIGURED',
      message: 'OTP service is not available right now. Please try again later or ask your pharmacy for help.',
    },
    503,
  )
}

async function sendOtpHandler(req: NextRequest) {
  const parsedBody = await parseBody(req, sendOtpHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const rawPhone = (body.phone || '').toString().trim()
  const email = (body.email || '').toString().toLowerCase().trim()
  const purpose = (body.purpose || 'login').toString()
  const lang = (body.lang || 'hi').toString()

  if (!rawPhone && !email) return badRequest('phone or email required')
  if (!['register', 'login', 'reset'].includes(purpose)) return badRequest('invalid purpose')

  // Daily cost cap, per-IP bucket (audit C-H04). Per-recipient + global
  // buckets are consumed in the messaging facade / email branch below.
  try {
    await consumeOtpIpDailyCap(clientIp(req.headers))
  } catch (err) {
    if (err instanceof DailyCapExceededError) {
      return fail(
        { code: err.code, message: err.message, details: { retryAfterSec: err.retryAfterSec } },
        429,
      )
    }
    throw err
  }

  // --- Email OTP: own code via Resend -> Brevo fallback. ---
  if (!rawPhone) {
    const emailConfigured = isEmailConfigured().any
    if (!emailConfigured && !devOtpLogEnabled()) return deliveryNotConfigured()
    const EMAIL_OTP_TTL_SEC = 600 // 10 minutes
    const user = await db.user.findUnique({ where: { email } })
    if (user && !user.active) {
      return fail({ code: 'ACCOUNT_INACTIVE', message: 'This account is not active. Please contact support.' }, 403)
    }
    const completedAccount = !!user && (user.isVerified || !!user.passwordHash)
    const eligible = purpose === 'register' ? !completedAccount : !!user
    // Anti-enumeration: identical generic response when not eligible.
    if (!eligible) return ok({ ok: true, message: 'If an account can receive a code, an OTP has been sent.', expiresInSec: EMAIL_OTP_TTL_SEC })
    // Per-email resend cooldown (code issued <60s ago is still fresh).
    if (user?.otpExpiry && user.otpExpiry.getTime() > Date.now() + (EMAIL_OTP_TTL_SEC - RESEND_COOLDOWN_SEC) * 1000 && user.otpPurpose === purpose) {
      const retryAfterSec = Math.ceil((user.otpExpiry.getTime() - (EMAIL_OTP_TTL_SEC - RESEND_COOLDOWN_SEC) * 1000 - Date.now()) / 1000)
      return fail({ code: 'OTP_RESEND_TOO_SOON', message: 'Please wait before requesting another OTP.', details: { retryAfterSec } }, 429)
    }
    try {
      await consumeOtpEmailDailyCap(email)
    } catch (err) {
      if (err instanceof DailyCapExceededError) {
        return fail(
          { code: err.code, message: err.message, details: { retryAfterSec: err.retryAfterSec } },
          429,
        )
      }
      throw err
    }
    const otp = generateOtp()
    const data = { otpHash: await hashOtp(otp), otpExpiry: new Date(Date.now() + EMAIL_OTP_TTL_SEC * 1000), otpPurpose: purpose }
    const record = user
      ? await db.user.update({ where: { id: user.id }, data })
      : await db.user.create({ data: { email, name: 'Pending', role: 'PATIENT', isVerified: false, ...data } })
    try {
      if (emailConfigured) {
        const mail = otpEmail(purpose as 'register' | 'login' | 'reset', otp, EMAIL_OTP_TTL_SEC / 60)
        await sendEmail({ to: email, ...mail })
      } else if (devOtpLogEnabled()) {
        // Double-gated at the log site: never fires in production.
        console.log(`[dev-otp] purpose=${purpose} to=${maskEmailForLog(email)} otp=${otp}`)
      }
    } catch (err) {
      // Delivery failed: invalidate the code so an undelivered OTP can
      // never be used, and tell the user honestly. OTP never logged.
      await db.user.update({ where: { id: record.id }, data: { otpHash: null, otpExpiry: null, otpPurpose: null } }).catch(() => {})
      if (err instanceof EmailNotConfigured) return deliveryNotConfigured()
      log.error({ msg: '[send-otp] Email delivery failed:', err: err instanceof Error ? err.message : 'unknown' })
      return fail({ code: 'OTP_DELIVERY_FAILED', message: 'We could not send the OTP email. Please check the email and try again.' }, 502)
    }
    return ok({ ok: true, message: 'OTP sent.', expiresInSec: EMAIL_OTP_TTL_SEC, resendAfterSec: RESEND_COOLDOWN_SEC })
  }

  // --- Phone OTP (primary patient flow) ---
  const phone = normalizeIndianPhone(rawPhone)
  if (!phone) {
    return fail({ code: 'INVALID_PHONE', message: 'Enter a valid 10-digit Indian mobile number.' }, 400)
  }

  const smsConfigured = isMessagingConfigured().sms
  if (!smsConfigured && !devOtpLogEnabled()) return deliveryNotConfigured()

  let user = await db.user.findFirst({ where: { phone: { in: phoneLookupVariants(phone.national) } } })

  // Reset needs an existing account; stay generic to avoid enumeration.
  if (purpose === 'reset' && !user) {
    return ok({ ok: true, message: 'If an account can receive a code, an OTP has been sent.', expiresInSec: OTP_TTL_SEC })
  }
  if (user && !user.active) {
    return fail({ code: 'ACCOUNT_INACTIVE', message: 'This account is not active. Please contact support.' }, 403)
  }

  // Per-number resend cooldown (OTP issued <60s ago is still fresh).
  if (user?.otpExpiry && user.otpExpiry.getTime() > Date.now() + (OTP_TTL_SEC - RESEND_COOLDOWN_SEC) * 1000) {
    const retryAfterSec = Math.ceil(
      (user.otpExpiry.getTime() - (OTP_TTL_SEC - RESEND_COOLDOWN_SEC) * 1000 - Date.now()) / 1000,
    )
    return fail(
      { code: 'OTP_RESEND_TOO_SOON', message: 'Please wait before requesting another OTP.', details: { retryAfterSec } },
      429,
    )
  }

  const otp = generateOtp()
  // Phone login/register are one flow; store a single purpose so verify
  // accepts either. Reset stays separate.
  const storedPurpose = purpose === 'reset' ? 'reset' : 'login'
  const data = {
    otpHash: await hashOtp(otp),
    otpExpiry: new Date(Date.now() + OTP_TTL_SEC * 1000),
    otpPurpose: storedPurpose,
  }
  if (user) {
    await db.user.update({ where: { id: user.id }, data })
  } else {
    user = await db.user.create({
      data: {
        email: `${phone.national}@pending.local`,
        phone: phone.national,
        name: 'Pending',
        role: 'PATIENT',
        preferredLanguage: normalizePreferredLanguage(lang) ?? 'hi',
        isVerified: false,
        ...data,
      },
    })
  }

  try {
    if (smsConfigured) {
      await sendOtpSms(phone.national, otp, lang)
    } else if (devOtpLogEnabled()) {
      // Dev only, double-gated at the log site: never fires in production.
      console.log(`[dev-otp] purpose=${purpose} to=${phone.masked} otp=${otp}`)
    }
  } catch (err) {
    // Delivery failed: invalidate the OTP so an undelivered code can
    // never be used, and tell the user honestly.
    await db.user
      .update({ where: { id: user.id }, data: { otpHash: null, otpExpiry: null, otpPurpose: null } })
      .catch(() => {})
    if (err instanceof MessagingNotConfigured) return deliveryNotConfigured()
    if (err instanceof DailyCapExceededError) {
      return fail(
        { code: err.code, message: err.message, details: { retryAfterSec: err.retryAfterSec } },
        429,
      )
    }
    log.error({ msg: '[send-otp] SMS delivery failed:', err: err instanceof Error ? err.message : 'unknown' })
    return fail(
      { code: 'OTP_DELIVERY_FAILED', message: 'We could not send the OTP SMS. Please check the number and try again.' },
      502,
    )
  }

  return ok({
    ok: true,
    message: 'OTP sent.',
    expiresInSec: OTP_TTL_SEC,
    resendAfterSec: RESEND_COOLDOWN_SEC,
    phone: phone.masked,
  })
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 15, windowSec: 60, name: 'send-otp', account: { limit: 3, windowSec: 60, fields: ['phone', 'email'] }, message: 'Too many OTP requests. Please wait a minute.' }, sendOtpHandler))
