import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getDeliveryOrderHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/delivery/orders/[id]
// Returns the full picture a delivery partner needs: order, items, patient
// (name + phone for tel: link + address + pincode), pharmacy (pickup address
// + pincode + phone), payment method, and delivery record (status, ETA, OTP).
async function getDeliveryOrderHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getDeliveryOrderHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const order = await db.order.findUnique({
    where: { id },
    include: {
      items: { include: { medicine: true } },
      patient: { include: { user: { select: safeUserSelect } } },
      pharmacy: { select: { id: true, name: true, address: true, pincode: true, city: true, latitude: true, longitude: true, user: { select: { phone: true } } } },
      payment: { select: { id: true, amount: true, method: true, status: true, currency: true } },
      delivery: { select: { id: true, orderId: true, partnerId: true, partnerName: true, partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true } }, // otp excluded: partner must receive it from patient, never read it from API
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
  })
  if (!order) return notFound('Order not found')
  if (session.role !== 'ADMIN' && (order.delivery as any)?.partnerId !== session.userId) {
    return notFound('Order not found')
  }
  if (order.fulfilmentType !== 'DELIVERY' || !order.delivery) return badRequest('Order is not a delivery order')

  return ok({ order })
}

export const GET = withObservability({ name: 'delivery.orders.get' }, getDeliveryOrderHandler)
