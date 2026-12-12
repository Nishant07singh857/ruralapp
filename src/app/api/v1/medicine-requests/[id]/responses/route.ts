import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

// POST /api/v1/medicine-requests/[id]/responses
// Pharmacy responds to a medicine request.
// Body: { status, quantity?, price?, pickupTime?, deliveryTime?, notes?, expiresAt? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
    if (!session || !session.pharmacyId) return badRequest('Pharmacy authentication required')

    const body = await req.json().catch(() => ({} as any))
    const validStatuses = ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'CAN_SOURCE', 'NOT_AVAILABLE']
    const status = validStatuses.includes(body.status) ? body.status : null
    if (!status) return badRequest('status must be one of: AVAILABLE, PARTIALLY_AVAILABLE, CAN_SOURCE, NOT_AVAILABLE')

    const request = await db.medicineRequest.findUnique({ where: { id }, include: { patient: { include: { user: true } } } })
    if (!request) return notFound('Medicine request not found')

    // Prevent duplicate responses by same pharmacy
    const existing = await db.pharmacyResponse.findFirst({ where: { requestId: id, pharmacyId: session.pharmacyId } })
    if (existing) return badRequest('You have already responded to this request')

    const response = await db.pharmacyResponse.create({
      data: {
        requestId: id,
        pharmacyId: session.pharmacyId,
        status,
        quantity: body.quantity ? parseInt(body.quantity) : null,
        price: body.price ? parseFloat(body.price) : null,
        pickupTime: body.pickupTime || null,
        deliveryTime: body.deliveryTime || null,
        notes: body.notes || null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : new Date(Date.now() + 6 * 60 * 60 * 1000),
      },
      include: { pharmacy: true },
    })

    // Update request status if first response
    if (request.status === 'OPEN') {
      await db.medicineRequest.update({ where: { id }, data: { status: 'RESPONDED' } })
    }

    // Notify patient
    if (request.patient?.user) {
      await db.notification.create({
        data: {
          userId: request.patient.userId,
          type: 'PHARMACY_RESPONDED',
          title: 'Pharmacy Responded',
          message: `${response.pharmacy.name} responded to your "${request.medicineName}" request.`,
          data: JSON.stringify({ requestId: id, responseId: response.id }),
        },
      })
      await relay({
        channel: channels.user(request.patient.userId),
        event: events.NOTIFICATION,
        payload: { type: 'PHARMACY_RESPONDED', title: 'Pharmacy Responded', message: `${response.pharmacy.name} responded to your request.`, requestId: id },
      })
      await relay({ channel: channels.request(id), event: events.REQUEST_RESPONSE, payload: { response } })
    }

    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'PHARMACY_RESPONDED',
        resourceType: 'MedicineRequest',
        resourceId: id,
        metadata: JSON.stringify({ pharmacyId: session.pharmacyId, status }),
      },
    })

    return ok({ response })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
