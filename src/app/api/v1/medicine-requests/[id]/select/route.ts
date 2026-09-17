import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// POST /api/v1/medicine-requests/[id]/select
// Patient selects a pharmacy response (converting to an order is done via /orders/create)
// Body: { responseId }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const body = await req.json().catch(() => ({} as any))
  const { responseId } = body
  if (!responseId) return badRequest('responseId required')

  const request = await db.medicineRequest.findUnique({ where: { id } })
  if (!request || request.patientId !== session.patientId) return notFound('Medicine request not found')

  const response = await db.pharmacyResponse.findUnique({ where: { id: responseId } })
  if (!response || response.requestId !== id) return notFound('Response not found')

  await db.pharmacyResponse.update({ where: { id: responseId }, data: { selected: true } })
  await db.medicineRequest.update({ where: { id }, data: { status: 'SELECTED' } })

  return ok({ response })
}
