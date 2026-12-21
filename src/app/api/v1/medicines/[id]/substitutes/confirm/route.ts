import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, fail, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'
import { fetchMedicineById } from '@/lib/generic-substitutes-server'
import { assessSubstitution } from '@/lib/generic-substitutes'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const paramsSchema = z.object({ id: idSchema })
const bodySchema = z.object({
  substituteMedicineId: idSchema,
  orderId: idSchema.optional(),
  prescriptionId: idSchema.optional(),
  note: longTextSchema.optional(),
})

export const runtime = 'nodejs'

// POST /api/v1/medicines/[id]/substitutes/confirm
// Body: { substituteMedicineId, orderId?, prescriptionId?, note? }
//
// Pharmacist confirmation of a generic substitution. PHARMACIST /
// PHARMACY_ADMIN only. This records an auditable confirmation; it does NOT
// mutate any order, stock or price — the integrator's order flow must apply
// the swap inside its own transaction, re-checking the schedule gate
// (schedule-gate.ts), stock reservation and pricing at that moment.
//
// Fail-closed rules:
// - Non-equivalent pair (composition/strength/form differ or unknown) -> 422.
// - Schedule X on either side -> 422, never confirmable online.
// - Schedule H/H1 or Rx-required -> a prescriptionId whose
//   verificationStatus is VERIFIED is mandatory; anything else -> 422.
// - When orderId is given, the pharmacist must belong to the order's
//   pharmacy (owner/member/session pharmacy), mirroring the gate route,
//   and a supplied prescription must be the order's prescription.
async function POSTHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const gate = await roleGate(req, ['PHARMACIST', 'PHARMACY_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, bodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const { substituteMedicineId, orderId, prescriptionId, note } = parsedBody.data

  const [source, substitute] = await Promise.all([
    fetchMedicineById(parsedParams.data.id),
    fetchMedicineById(substituteMedicineId),
  ])
  if (!source) return notFound('Medicine not found')
  if (!substitute) return notFound('Substitute medicine not found')

  const assessment = assessSubstitution(source, substitute)
  if (!assessment.equivalent) {
    return fail(
      {
        code: 'NOT_EQUIVALENT',
        message:
          'Substitute is not equivalent (same composition, strength and form required); ' +
          'Schedule X can never be substituted online.',
        details: { reasons: assessment.reasons },
      },
      422,
    )
  }

  let order: any = null
  if (orderId) {
    order = await (db as any).order.findUnique({
      where: { id: orderId },
      include: { pharmacy: { select: { userId: true } } },
    })
    if (!order) return notFound('Order not found')
    let ownPharmacy =
      session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!ownPharmacy) {
      const member = await (db as any).pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      ownPharmacy = !!member
    }
    if (!ownPharmacy) return notFound('Order not found')
    if (['CANCELLED', 'REJECTED', 'DELIVERED'].includes(order.status)) {
      return badRequest(`Order is ${order.status}`)
    }
  }

  const effectivePrescriptionId = prescriptionId ?? order?.prescriptionId ?? null
  if (order && prescriptionId && order.prescriptionId && prescriptionId !== order.prescriptionId) {
    return badRequest('prescriptionId does not match the order prescription')
  }
  if (assessment.requiresPrescription) {
    if (!effectivePrescriptionId) {
      return fail(
        {
          code: 'PRESCRIPTION_REQUIRED',
          message:
            `Schedule ${assessment.scheduleClass} substitution requires a valid, ` +
            'verified prescription.',
        },
        422,
      )
    }
    const prescription = await (db as any).prescription.findUnique({
      where: { id: effectivePrescriptionId },
      select: { id: true, verificationStatus: true },
    })
    if (!prescription || prescription.verificationStatus !== 'VERIFIED') {
      return fail(
        {
          code: 'PRESCRIPTION_NOT_VERIFIED',
          message: 'Prescription is not verified; substitution cannot be confirmed.',
        },
        422,
      )
    }
  }

  const audit = await (db as any).auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'MEDICINE_SUBSTITUTION_CONFIRMED',
      resourceType: 'Medicine',
      resourceId: source.id,
      // Ids and flags only — no patient PII, no prescription content.
      metadata: JSON.stringify({
        sourceMedicineId: source.id,
        substituteMedicineId: substitute.id,
        orderId: orderId ?? null,
        prescriptionId: effectivePrescriptionId,
        scheduleClass: assessment.scheduleClass,
        dispensingRegisterRequired: assessment.dispensingRegisterRequired,
        note: note?.trim() ? note.trim().slice(0, 500) : null,
      }),
    },
    select: { id: true, createdAt: true },
  })

  return ok(
    {
      confirmationId: audit.id,
      confirmedAt: audit.createdAt,
      confirmedByPharmacistId: session.userId,
      sourceMedicineId: source.id,
      substituteMedicineId: substitute.id,
      orderId: orderId ?? null,
      scheduleClass: assessment.scheduleClass,
      dispensingRegisterRequired: assessment.dispensingRegisterRequired,
      // The order itself is untouched; integrator applies the swap.
      orderMutated: false,
    },
    201,
  )
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
