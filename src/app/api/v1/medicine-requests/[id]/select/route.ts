import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, roleGate, forbidden } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { selectBlockReason } from '@/lib/broadcast'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const postBodySchema = z.object({
  responseId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/medicine-requests/[id]/select
// Patient selects a pharmacy response (converting to an order is done via
// /orders/create). Body (unchanged): { responseId }
// Selection is the anonymization boundary: only now is patient contact
// revealed to the selected pharmacy (notification + detail view).
//
// HIGH-16 fail-closed: selection is SINGLE and final. Only a valid,
// unexpired, positively-priced AVAILABLE/PARTIALLY_AVAILABLE/CAN_SOURCE
// response on a consented (OPEN/RESPONDED) request can be selected.
// Re-selecting a different pharmacy is rejected (previously each
// re-select revealed the patient phone to another pharmacy); re-selecting
// the same response is an idempotent no-op with no new reveal. The
// OPEN/RESPONDED -> SELECTED transition is a compare-and-swap inside the
// transaction, so concurrent selects cannot both win.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!session.patientId) return forbidden('Patient authentication required')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { responseId } = body
  if (!responseId) return badRequest('responseId required')

  const request = await db.medicineRequest.findUnique({
    where: { id },
    include: {
      patient: { include: { user: { select: { name: true, phone: true } } } },
      responses: { select: { id: true, selected: true } },
    },
  })
  if (!request || request.patientId !== session.patientId) return notFound('Medicine request not found')

  const response = await db.pharmacyResponse.findUnique({
    where: { id: responseId },
    include: { pharmacy: { select: { id: true, userId: true, name: true } } },
  })
  if (!response || response.requestId !== id) return notFound('Response not found')

  const selectedResponseId = (request.responses || []).find((r: any) => r.selected)?.id ?? null
  const block = selectBlockReason({
    requestStatus: request.status,
    requestExpiresAt: request.expiresAt,
    response,
    selectedResponseId,
  })
  if (!block.ok) return badRequest(block.message, block.code)
  if (block.alreadySelected) {
    // Idempotent replay: no state change, no new phone reveal/notification.
    return ok({ response, idempotentReplay: true })
  }

  let selected: any
  try {
    selected = await db.$transaction(async (tx: any) => {
      // CAS claim: exactly one concurrent select can move the request out
      // of OPEN/RESPONDED; losers roll back and get ALREADY_SELECTED.
      const claimed = await tx.medicineRequest.updateMany({
        where: { id, status: { in: ['OPEN', 'RESPONDED'] } },
        data: { status: 'SELECTED' },
      })
      if (claimed.count !== 1) throw new Error('ALREADY_SELECTED')
      const updated = await tx.pharmacyResponse.update({
        where: { id: responseId },
        data: { selected: true },
      })
      await tx.medicineRequestBroadcastTarget.updateMany({
        where: { requestId: id, pharmacyId: response.pharmacyId },
        data: { status: 'SELECTED' },
      })
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'MEDICINE_REQUEST_SELECTED',
          resourceType: 'MedicineRequest',
          resourceId: id,
          metadata: JSON.stringify({
            responseId,
            pharmacyId: response.pharmacyId,
            // Phone is revealed to this one pharmacy only, exactly once.
            phoneRevealedToPharmacyId: response.pharmacyId,
          }),
        },
      })
      return updated
    })
  } catch (e: any) {
    if (e?.message === 'ALREADY_SELECTED') {
      return badRequest(
        'A pharmacy has already been selected for this request and cannot be changed',
        'ALREADY_SELECTED',
      )
    }
    throw e
  }

  // Reveal patient contact to the selected pharmacy only (post-commit,
  // exactly once — the CAS above guarantees a single winner).
  if (response.pharmacy?.userId) {
    const patientName = request.patient?.user?.name || 'Patient'
    const patientPhone = request.patient?.user?.phone || ''
    await db.notification.create({
      data: {
        userId: response.pharmacy.userId,
        type: 'MEDICINE_REQUEST_SELECTED',
        title: 'Your response was selected',
        message: `${patientName} selected your response for "${request.medicineName}"${patientPhone ? ` — contact: ${patientPhone}` : ''}.`,
        data: JSON.stringify({ requestId: id, responseId }),
      },
    })
    await relay({
      channel: channels.user(response.pharmacy.userId),
      event: events.NOTIFICATION,
      payload: { type: 'MEDICINE_REQUEST_SELECTED', requestId: id, responseId },
    })
  }

  return ok({ response: selected })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
