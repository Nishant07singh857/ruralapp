// POST /api/v1/assisted-requests — ASHA/pharmacy-assisted ordering (core
// flow for users who cannot operate the app themselves).
// Assistant (PHARMACY_ADMIN/PHARMACIST/ASHA_WORKER/SUPPORT_AGENT) enters the
// patient's phone + medicine; we create the MedicineRequest as
// PENDING_CONSENT (NOT broadcast, invisible to pharmacies) and SMS an OTP
// to THE PATIENT. Only POST /assisted-requests/[id]/verify with that OTP
// activates + broadcasts it. Fail-closed: no SMS config => 503, request
// cancelled, nothing claimed sent. The assistant is audit-logged; the
// patient is notified and sees the request in their own list.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { parseBody, idSchema, pincodeSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { generateOtp, hashOtp } from '@/lib/auth'
import { sendOtpSms, phoneLookupVariants, normalizeIndianPhone, MessagingNotConfigured } from '@/lib/messaging'
import {
  ASSISTANT_ROLES, ASSISTED_OTP_TTL_SEC, ASSISTED_PENDING_STATUS, assistedPayloadHash,
} from '@/lib/assisted-ordering'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const bodySchema = z.object({
  patientPhone: z.string().trim().min(10).max(15),
  medicineName: z.string().trim().min(1).max(200),
  medicineId: idSchema.optional(),
  quantity: z.number().int().min(1).max(1000).default(1),
  prescriptionId: idSchema.optional(),
  pincode: pincodeSchema.optional(),
  city: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
  radiusKm: z.number().int().min(1).max(10000).default(50), // stored clamped to min 50 below
})

async function handler(req: NextRequest) {
  const gate = await roleGate(req, [...ASSISTANT_ROLES])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  const phone = normalizeIndianPhone(body.patientPhone)
  if (!phone) return fail({ code: 'INVALID_PHONE', message: 'Patient ka sahi mobile number likhein / Enter a valid patient mobile number.' }, 400)

  const patientUser = await db.user.findFirst({
    where: { phone: { in: phoneLookupVariants(phone) }, role: 'PATIENT' },
    include: { patient: { select: { id: true } } },
  })
  if (!patientUser?.patient) {
    return fail({
      code: 'PATIENT_NOT_FOUND',
      message: 'Is number par patient account nahi mila. Pehle patient ka registration karwayein (OTP unke phone par jayega), phir assisted order karein.',
    }, 404)
  }
  if (patientUser.id === session.userId) return fail({ code: 'SELF_ASSIST', message: 'Use the normal order flow for yourself.' }, 400)

  const payload = {
    patientId: patientUser.patient.id,
    medicineName: body.medicineName,
    medicineId: body.medicineId ?? null,
    quantity: body.quantity,
    prescriptionId: body.prescriptionId ?? null,
    pincode: body.pincode ?? null,
  }
  const request = await db.medicineRequest.create({
    data: {
      patientId: payload.patientId,
      medicineName: payload.medicineName,
      medicineId: payload.medicineId,
      quantity: payload.quantity,
      prescriptionId: payload.prescriptionId,
      status: ASSISTED_PENDING_STATUS,
      radiusKm: Math.min(Math.max(body.radiusKm, 50), 10000),
      pincode: payload.pincode,
      city: body.city ?? null,
      notes: body.notes ?? null,
      expiresAt: new Date(Date.now() + 24 * 3600_000),
    },
  })

  const otp = generateOtp()
  const otpRecord = {
    otpHash: await hashOtp(otp),
    payloadHash: assistedPayloadHash(payload),
    expiresAt: new Date(Date.now() + ASSISTED_OTP_TTL_SEC * 1000).toISOString(),
    attempts: 0,
    consumedAt: null as string | null,
    assistantId: session.userId,
    assistantRole: session.role,
  }
  await db.domainEvent.create({
    data: {
      eventType: 'ASSISTED_CONSENT_OTP_ISSUED', aggregateType: 'AssistedRequest',
      aggregateId: request.id, payload: JSON.stringify(otpRecord), actorId: session.userId,
    },
  })

  try {
    await sendOtpSms(phone.e164, otp, patientUser.preferredLanguage || 'hi')
  } catch (e) {
    // Honest failure: cancel the pending request, claim nothing.
    await db.medicineRequest.update({ where: { id: request.id }, data: { status: 'CANCELLED' } })
    await db.auditLog.create({
      data: {
        actorId: session.userId, actorRole: session.role, action: 'ASSISTED_REQUEST_OTP_FAILED',
        resourceType: 'MedicineRequest', resourceId: request.id,
        metadata: JSON.stringify({ patientId: payload.patientId, reason: e instanceof MessagingNotConfigured ? 'SMS_NOT_CONFIGURED' : 'SMS_SEND_FAILED' }),
      },
    })
    return fail({
      code: e instanceof MessagingNotConfigured ? 'OTP_DELIVERY_NOT_CONFIGURED' : 'OTP_SEND_FAILED',
      message: 'Patient ke phone par OTP nahi bheja ja saka. Kuch der baad phir koshish karein.',
    }, 503)
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'ASSISTED_REQUEST_CREATED',
      resourceType: 'MedicineRequest', resourceId: request.id,
      metadata: JSON.stringify({ patientId: payload.patientId, medicineName: payload.medicineName, quantity: payload.quantity }),
    },
  })
  return ok({
    requestId: request.id,
    status: ASSISTED_PENDING_STATUS,
    patientName: patientUser.name,
    otpExpiresInSec: ASSISTED_OTP_TTL_SEC,
    message: 'Patient ke phone par OTP gaya hai. Patient se OTP poochh kar yahan bharein — yahi unki ijazat (consent) hai.',
  }, 201)
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 20, windowSec: 600, name: 'assisted-create' }, handler))
