import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'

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
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { responseId } = body
  if (!responseId) return badRequest('responseId required')

  const request = await db.medicineRequest.findUnique({
    where: { id },
    include: { patient: { include: { user: { select: { name: true, phone: true } } } } },
  })
  if (!request || request.patientId !== session.patientId) return notFound('Medicine request not found')

  const response = await db.pharmacyResponse.findUnique({
    where: { id: responseId },
    include: { pharmacy: { select: { id: true, userId: true, name: true } } },
  })
  if (!response || response.requestId !== id) return notFound('Response not found')

  await db.pharmacyResponse.updateMany({
    where: { requestId: id, selected: true },
    data: { selected: false },
  })
  const selected = await db.pharmacyResponse.update({
    where: { id: responseId },
    data: { selected: true },
  })
  await db.medicineRequest.update({ where: { id }, data: { status: 'SELECTED' } })
  await db.medicineRequestBroadcastTarget.updateMany({
    where: { requestId: id, pharmacyId: response.pharmacyId },
    data: { status: 'SELECTED' },
  })

  // Reveal patient contact to the selected pharmacy only.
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

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'MEDICINE_REQUEST_SELECTED',
      resourceType: 'MedicineRequest',
      resourceId: id,
      metadata: JSON.stringify({ responseId, pharmacyId: response.pharmacyId }),
    },
  })

  return ok({ response: selected })
}
