// POST /api/v1/assisted-requests/[id]/verify { otp }
// The patient-OTP consent step: verifies the OTP issued at creation
// (payload-bound, expiring, attempt-capped, single-use), then activates
// the request (PENDING_CONSENT -> OPEN), broadcasts to nearby pharmacies,
// records a Consent row, notifies the patient, and audit-logs both the
// assistant and the consent. Only the creating assistant (or an admin)
// may verify — another assistant cannot hijack the consent.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, forbidden, notFound, roleGate } from '@/lib/api'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { verifyOtp } from '@/lib/auth'
import { broadcastMedicineRequest, responseDueAt } from '@/lib/broadcast'
import {
  ASSISTANT_ROLES, ASSISTED_PENDING_STATUS, assistedPayloadHash, assistedVerifyPrecheck,
} from '@/lib/assisted-ordering'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const paramsSchema = z.object({ id: idSchema })
const bodySchema = z.object({ otp: z.string().trim().regex(/^\d{6}$/, '6-digit OTP') })

async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const gate = await roleGate(req, [...ASSISTANT_ROLES, 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response

  const request = await db.medicineRequest.findUnique({
    where: { id: parsedParams.data.id },
    include: { patient: { select: { id: true, userId: true } } },
  })
  if (!request) return notFound('Assisted request not found')

  const events = await db.domainEvent.findMany({
    where: { aggregateType: 'AssistedRequest', aggregateId: request.id },
    orderBy: { createdAt: 'desc' }, take: 1,
  })
  const record = events[0] ? JSON.parse(events[0].payload) : null
  if (!record) return fail({ code: 'NOT_ASSISTED', message: 'This is not an assisted request.' }, 400)
  if (record.assistantId !== session.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return forbidden('Only the assistant who created this request can verify patient consent')
  }

  const currentHash = assistedPayloadHash({
    patientId: request.patientId, medicineName: request.medicineName,
    medicineId: request.medicineId, quantity: request.quantity,
    prescriptionId: request.prescriptionId, pincode: request.pincode,
  })
  const precheck = assistedVerifyPrecheck(request.status, record, currentHash)
  if (!precheck.ok) return fail({ code: precheck.code, message: precheck.message }, 409)

  const valid = await verifyOtp(parsed.data.otp, record.otpHash)
  if (!valid) {
    record.attempts += 1
    await db.domainEvent.create({
      data: {
        eventType: 'ASSISTED_CONSENT_OTP_FAILED', aggregateType: 'AssistedRequest',
        aggregateId: request.id, payload: JSON.stringify(record), actorId: session.userId,
      },
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId, actorRole: session.role, action: 'ASSISTED_CONSENT_OTP_WRONG',
        resourceType: 'MedicineRequest', resourceId: request.id,
        metadata: JSON.stringify({ attempts: record.attempts }),
      },
    })
    return fail({ code: 'INVALID_OTP', message: 'OTP galat hai. Patient ke phone par aaya 6-digit OTP sahi se bharein.' }, 401)
  }

  record.consumedAt = new Date().toISOString()
  await db.domainEvent.create({
    data: {
      eventType: 'ASSISTED_CONSENT_GRANTED', aggregateType: 'AssistedRequest',
      aggregateId: request.id, payload: JSON.stringify(record), actorId: session.userId,
    },
  })

  // Activate only from PENDING_CONSENT (race-safe), then broadcast.
  const activated = await db.medicineRequest.updateMany({
    where: { id: request.id, status: ASSISTED_PENDING_STATUS },
    data: { status: 'OPEN', responseDueAt: responseDueAt(new Date()) },
  })
  if (activated.count === 0) return fail({ code: 'ALREADY_CONSENTED', message: 'Patient consent already recorded.' }, 409)

  await db.consent.create({
    data: {
      patientId: request.patientId,
      granteeId: session.pharmacyId || session.userId,
      granteeType: session.role === 'ASHA_WORKER' ? 'ASHA_WORKER' : 'PHARMACY',
      scope: 'ASSISTED_ORDER', status: 'ACTIVE',
      expiresAt: request.expiresAt,
    },
  })

  const fresh = await db.medicineRequest.findUnique({ where: { id: request.id } })
  const broadcast = fresh ? await broadcastMedicineRequest(db, fresh).catch(() => null) : null

  await db.notification.create({
    data: {
      userId: request.patient.userId, type: 'ASSISTED_REQUEST_CREATED',
      title: 'Aapke liye dawai ki request bhej di gayi',
      message: `${session.name} ne aapki ijazat (OTP) se "${request.medicineName}" x${request.quantity} ki request paas ki pharmacies ko bheji hai. Jawab aate hi aapko bataya jayega.`,
      data: JSON.stringify({ requestId: request.id, assistantId: session.userId }),
    },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'ASSISTED_CONSENT_GRANTED',
      resourceType: 'MedicineRequest', resourceId: request.id,
      metadata: JSON.stringify({ patientId: request.patientId, broadcastTargets: broadcast?.targetCount ?? null }),
    },
  })
  return ok({
    requestId: request.id, status: 'OPEN',
    broadcastTargets: broadcast?.targetCount ?? 0,
    message: 'Patient ki ijazat mil gayi. Request paas ki pharmacies ko bhej di gayi hai.',
  })
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 20, windowSec: 600, name: 'assisted-verify' }, handler))
