import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, forbidden, roleGate } from '@/lib/api'
import { evaluateGate } from '@/lib/schedule-gate'
import { broadcastMedicineRequest, responseDueAt } from '@/lib/broadcast'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, intSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  quantity: intSchema.nullable().optional(),
})

const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/refills/[id]/reorder — one-tap refill reorder.
// Body: { quantity? } (defaults to the schedule quantity)
//
// Order creation is not a callable lib (it lives in the /orders/create
// route handler with pricing/coupon/stock-reservation), so reorder creates
// an anonymized medicine-request broadcast to nearby verified pharmacies —
// the patient then selects a response and checks out as usual. Before
// broadcasting we re-check:
//   - Schedule gate: Schedule X is refused outright; H/H1 without a
//     VERIFIED prescription BOUND to this patient + medicine + quantity +
//     expiry proceeds but is flagged gateStatus=PENDING (pharmacist
//     approval will be required at order time, as usual).
//   - Stock at the last fulfilling pharmacy (reported, never assumed;
//     out-of-stock there does not block the broadcast to others).
// The schedule is snoozed 7 days so reminders pause while this reorder is
// in flight; a delivered reorder order refreshes nextDueAt via sync.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const authGate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!authGate.session) return authGate.response
  const session = authGate.session
  const patientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
  if (!patientId) return forbidden('Patient profile not found')

  const schedule = await db.refillSchedule.findUnique({ where: { id } })
  if (!schedule || schedule.patientId !== patientId) return notFound('Refill schedule not found')
  if (schedule.status === 'CANCELLED' || schedule.status === 'COMPLETED') {
    return badRequest(`Refill schedule is ${schedule.status.toLowerCase()}`)
  }

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const quantity = body.quantity != null ? parseInt(body.quantity, 10) : schedule.quantity
  if (Number.isNaN(quantity) || quantity < 1 || quantity > 999) return badRequest('Invalid quantity')

  // ---------- Schedule gate re-check ----------
  const medicine = schedule.medicineId
    ? await db.medicine.findUnique({ where: { id: schedule.medicineId } })
    : await db.medicine.findFirst({ where: { name: schedule.medicineName } })
  let prescription: any = null
  if (schedule.prescriptionId) {
    prescription = await db.prescription.findUnique({
      where: { id: schedule.prescriptionId },
      select: {
        id: true, patientId: true, verificationStatus: true, status: true,
        issuedAt: true, verifiedAt: true,
        items: { select: { medicineName: true, quantity: true, strength: true } },
      },
    })
    if (prescription && prescription.patientId !== patientId) prescription = null
  }
  const gate = evaluateGate(
    [{
      medicineName: schedule.medicineName,
      medicineId: medicine?.id ?? schedule.medicineId ?? null,
      medicine: medicine ?? { name: schedule.medicineName },
      quantity,
    }],
    prescription,
    { patientId },
  )
  if (gate.gateStatus === 'REJECTED') {
    return badRequest(gate.reason || 'This medicine cannot be sold online')
  }

  // ---------- Stock check at last fulfilling pharmacy ----------
  let stock: { pharmacyId: string; availableQuantity: number | null; inStock: boolean } | null = null
  if (schedule.pharmacyId && medicine?.id) {
    const inventory = await db.inventory.findUnique({
      where: { pharmacyId_medicineId: { pharmacyId: schedule.pharmacyId, medicineId: medicine.id } },
      select: { quantity: true, availabilityStatus: true },
    })
    stock = {
      pharmacyId: schedule.pharmacyId,
      availableQuantity: inventory?.quantity ?? null,
      inStock: !!inventory && inventory.quantity >= quantity && inventory.availabilityStatus !== 'OUT_OF_STOCK',
    }
  }

  // ---------- Create + broadcast medicine request ----------
  const patient = await db.patient.findUnique({
    where: { id: patientId },
    select: { latitude: true, longitude: true, city: true, pincode: true },
  })
  const now = new Date()
  const request = await db.medicineRequest.create({
    data: {
      idempotencyKey: randomUUID(),
      patientId,
      medicineName: schedule.medicineName,
      medicineId: medicine?.id ?? schedule.medicineId ?? null,
      quantity,
      prescriptionId: prescription?.id ?? null,
      status: 'OPEN',
      radiusKm: 10,
      latitude: patient?.latitude ?? null,
      longitude: patient?.longitude ?? null,
      pincode: patient?.pincode ?? null,
      city: patient?.city ?? null,
      notes: 'Refill reorder',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      responseDueAt: responseDueAt(now),
    },
  })
  const broadcast = await broadcastMedicineRequest(db, request, { now })

  await db.refillSchedule.update({
    where: { id },
    data: { snoozedUntil: new Date(Date.now() + 7 * 86400_000), lastRemindedAt: now },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REFILL_REORDER',
      resourceType: 'RefillSchedule',
      resourceId: id,
      metadata: JSON.stringify({
        requestId: request.id,
        medicineName: schedule.medicineName,
        quantity,
        gateStatus: gate.gateStatus,
        stock,
        broadcastTargets: broadcast.targetCount,
      }),
    },
  })

  return ok({
    request,
    broadcast: {
      mode: broadcast.mode,
      targetCount: broadcast.targetCount,
      responseDueAt: broadcast.responseDueAt,
      slaMinutes: 30,
    },
    gate: { gateStatus: gate.gateStatus, reason: gate.reason, highestSchedule: gate.highestSchedule },
    stock,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
