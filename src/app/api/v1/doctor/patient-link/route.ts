// Doctor first-prescription patient link (HIGH item 27).
//
// Deadlock fixed: a doctor could only prescribe to patients already on
// a prior prescription. A NEW patient is now linked by patient consent:
//   POST { action: 'request-otp', phone }  -> OTP SMS to the patient
//   POST { action: 'verify-otp', phone, otp }
//        -> creates an ACTIVE CONSULT Consent (patient -> this doctor,
//           90 days) and only then reveals { patientId, patientName }.
//
// Anti-enumeration: request-otp returns the identical generic response
// whether or not the phone belongs to a patient, and no patient data
// is returned before the OTP (proof of phone possession = consent) is
// verified. Fail-closed: SMS unconfigured => 503 before any lookup;
// wrong/expired/mismatched code => one generic 400. The OTP is bound
// to this doctor via User.otpPurpose = `doctor_rx_link:<doctorId>`, so
// a code issued for one doctor cannot link the patient to another.

import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, forbidden, roleGate } from '@/lib/api'
import { parseBody, phoneStringSchema } from '@/lib/validation'
import { generateOtp, hashOtp, verifyOtp } from '@/lib/auth'
import { licenceBlockReason } from '@/lib/licence'
import { recordConsentEvent, legalNoticeStamp } from '@/lib/consent'
import { withRateLimit } from '@/lib/with-rate-limit'
import {
  isMessagingConfigured,
  normalizeIndianPhone,
  phoneLookupVariants,
  sendOtpSms,
} from '@/lib/messaging'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const bodySchema = z.object({
  action: z.enum(['request-otp', 'verify-otp']),
  phone: phoneStringSchema,
  otp: z.string().trim().regex(/^\d{6}$/).optional(),
})

const OTP_TTL_SEC = 600
const CONSENT_DAYS = 90
const GENERIC_SENT = {
  ok: true,
  message: 'If this number belongs to a patient, an OTP has been sent to it. Ask the patient for the code.',
  expiresInSec: OTP_TTL_SEC,
}

function devOtpLogEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_OTP_LOG === 'true'
}

async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['DOCTOR'])
  if (!gate.session) return gate.response
  const session = gate.session
  const doctor = session.doctorId
    ? await db.doctor.findUnique({ where: { id: session.doctorId } })
    : await db.doctor.findUnique({ where: { userId: session.userId } })
  if (!doctor || doctor.userId !== session.userId) return forbidden('Doctor profile not found')
  const block = licenceBlockReason(doctor, 'Doctor')
  if (block) return forbidden(block)

  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const { action, phone: rawPhone, otp } = parsed.data
  const phone = normalizeIndianPhone(rawPhone)
  if (!phone) {
    return fail({ code: 'INVALID_PHONE', message: 'Enter a valid 10-digit Indian mobile number.' }, 400)
  }
  const purpose = `doctor_rx_link:${doctor.id}`

  const findPatientUser = () =>
    db.user.findFirst({
      where: { phone: { in: phoneLookupVariants(rawPhone) }, active: true },
      include: { patient: { select: { id: true } } },
    })

  if (action === 'request-otp') {
    // Config check BEFORE lookup: identical outcome for every number.
    if (!isMessagingConfigured().sms && !devOtpLogEnabled()) {
      return fail(
        { code: 'OTP_DELIVERY_NOT_CONFIGURED', message: 'OTP service is not available right now. Please try again later.' },
        503,
      )
    }
    const user = await findPatientUser()
    if (user?.patient) {
      const code = generateOtp()
      await db.user.update({
        where: { id: user.id },
        data: {
          otpHash: await hashOtp(code),
          otpExpiry: new Date(Date.now() + OTP_TTL_SEC * 1000),
          otpPurpose: purpose,
        },
      })
      try {
        if (isMessagingConfigured().sms) {
          await sendOtpSms(phone.e164, code, user.preferredLanguage || 'hi')
        } else if (devOtpLogEnabled()) {
          console.log(`[dev-otp] purpose=${purpose} to=${phone.masked} otp=${code}`)
        }
      } catch {
        // Undelivered code must never be usable; response stays generic.
        await db.user.update({
          where: { id: user.id },
          data: { otpHash: null, otpExpiry: null, otpPurpose: null },
        }).catch(() => {})
        return fail(
          { code: 'OTP_DELIVERY_FAILED', message: 'We could not send the OTP. Please try again.' },
          502,
        )
      }
    }
    return ok(GENERIC_SENT)
  }

  // verify-otp
  if (!otp) return fail({ code: 'BAD_REQUEST', message: 'OTP code required' }, 400)
  const genericInvalid = () =>
    fail({ code: 'INVALID_OTP', message: 'Invalid or expired code. Ask the patient for the latest code.' }, 400)
  const user = await findPatientUser()
  if (!user?.patient || !user.otpHash || user.otpPurpose !== purpose) return genericInvalid()
  if (!user.otpExpiry || user.otpExpiry.getTime() <= Date.now()) return genericInvalid()
  if (!(await verifyOtp(otp, user.otpHash))) return genericInvalid()

  // Consent proven. Clear the code, replace any prior link consent.
  await db.user.update({
    where: { id: user.id },
    data: { otpHash: null, otpExpiry: null, otpPurpose: null },
  })
  await db.consent.updateMany({
    where: {
      patientId: user.patient.id, granteeId: doctor.id,
      granteeType: 'DOCTOR', scope: 'CONSULT', status: 'ACTIVE',
    },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })
  const consent = await db.consent.create({
    data: {
      patientId: user.patient.id, granteeId: doctor.id, granteeType: 'DOCTOR',
      scope: 'CONSULT', status: 'ACTIVE',
      expiresAt: new Date(Date.now() + CONSENT_DAYS * 24 * 3600_000),
    },
  })
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null
  await recordConsentEvent(consent.id, 'GRANTED', session.userId, ip)
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: 'DOCTOR_PATIENT_LINKED', resourceType: 'Consent', resourceId: consent.id,
      metadata: JSON.stringify({ patientId: user.patient.id, doctorId: doctor.id, via: 'patient-otp', ...legalNoticeStamp() }),
      ipAddress: ip,
    },
  })
  return ok({ patientId: user.patient.id, patientName: user.name, consentId: consent.id })
}

export const POST = withApiErrorEnvelope(withRateLimit(
  { failClosed: true, limit: 10, windowSec: 300, name: 'doctor-patient-link' },
  handler,
))
