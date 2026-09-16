import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

// POST /api/v1/orders/create
// Body: {
//   pharmacyId,
//   items: [{ medicineId?, medicineName, quantity, price, mrp? }],
//   fulfilmentType ('DELIVERY'|'PICKUP'),
//   prescriptionId?,
//   deliveryAddress?, deliveryPincode?,
//   couponCode?
// }
// Server computes the final payable amount — never trust client totals.
export async function POST(req: NextRequest) {
  const session = requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const body = await req.json().catch(() => ({} as any))
  const { pharmacyId } = body
  const items: any[] = Array.isArray(body.items) ? body.items : []
  const fulfilmentType = body.fulfilmentType === 'PICKUP' ? 'PICKUP' : 'DELIVERY'

  if (!pharmacyId) return badRequest('pharmacyId required')
  if (!items.length) return badRequest('At least one item required')

  const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
  if (!pharmacy || pharmacy.verificationStatus !== 'APPROVED') return badRequest('Pharmacy not approved')

  // Validate against inventory for each item
  let medicineTotal = 0
  const orderItems: any[] = []
  for (const it of items) {
    let unitPrice = it.price
    let mrp = it.mrp
    let medId = it.medicineId || null
    let medName = it.medicineName
    if (medId) {
      const inv = await db.inventory.findUnique({
        where: { pharmacyId_medicineId: { pharmacyId, medicineId: medId } },
        include: { medicine: true },
      })
      if (!inv) return badRequest(`Medicine ${medName} not in pharmacy inventory`)
      if (inv.availabilityStatus === 'OUT_OF_STOCK') return badRequest(`${inv.medicine.name} is out of stock`)
      unitPrice = inv.sellingPrice
      mrp = inv.mrp
      medName = inv.medicine.name
    }
    const qty = parseInt(it.quantity || '1')
    if (Number.isNaN(qty) || qty < 1) return badRequest('Invalid quantity')
    medicineTotal += unitPrice * qty
    orderItems.push({ medicineId: medId, medicineName: medName, quantity: qty, price: unitPrice, mrp })
  }

  // Pricing engine — server-authoritative
  const deliveryFee = fulfilmentType === 'PICKUP' ? 0 : 30
  const platformFee = 10
  const taxAmount = Math.round(medicineTotal * 0.05 * 100) / 100 // 5% GST for demo
  let discountAmount = 0
  if (body.couponCode === 'SWASTH10') discountAmount = Math.round(medicineTotal * 0.1 * 100) / 100
  const totalAmount = Math.round((medicineTotal + deliveryFee + platformFee + taxAmount - discountAmount) * 100) / 100

  const orderCode = `ORD-${Math.floor(100000 + Math.random() * 899999)}`
  const pricingSnapshot = JSON.stringify({ medicineTotal, deliveryFee, platformFee, taxAmount, discountAmount, totalAmount })

  const order = await db.order.create({
    data: {
      orderCode,
      patientId: session.patientId,
      pharmacyId,
      status: 'REQUESTED',
      fulfilmentType,
      medicineTotal: Math.round(medicineTotal * 100) / 100,
      deliveryFee,
      platformFee,
      taxAmount,
      discountAmount,
      totalAmount,
      pricingSnapshot,
      prescriptionId: body.prescriptionId || null,
      notes: body.notes || null,
      deliveryAddress: body.deliveryAddress || null,
      deliveryPincode: body.deliveryPincode || null,
      items: { create: orderItems },
      statusHistory: { create: [{ status: 'REQUESTED', actorId: session.userId }] },
      payment: {
        create: {
          amount: totalAmount,
          method: body.paymentMethod || 'UPI',
          status: 'PENDING',
        },
      },
      delivery: fulfilmentType === 'DELIVERY'
        ? {
            create: {
              status: 'ASSIGNED',
              partnerName: 'Auto-assigned Rider',
              partnerPhone: '9000000000',
              etaMinutes: 60,
              otp: String(Math.floor(1000 + Math.random() * 9000)),
            },
          }
        : undefined,
    },
    include: {
      items: true,
      patient: { include: { user: true } },
      pharmacy: true,
      payment: true,
      delivery: true,
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
  })

  // Notify pharmacy
  if (pharmacy.userId) {
    await db.notification.create({
      data: {
        userId: pharmacy.userId,
        type: 'ORDER_CONFIRMED',
        title: 'New Order',
        message: `Order ${order.orderCode} from ${session.name}. Total ₹${totalAmount}`,
        data: JSON.stringify({ orderId: order.id, orderCode: order.orderCode }),
      },
    })
  }
  await relay({ channel: channels.pharmacy(pharmacyId), event: events.NOTIFICATION, payload: { type: 'ORDER_CONFIRMED', orderId: order.id, orderCode: order.orderCode } })
  await relay({ channel: channels.order(order.id), event: events.ORDER_STATUS, payload: { orderId: order.id, status: 'REQUESTED' } })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'ORDER_CREATED',
      resourceType: 'Order',
      resourceId: order.id,
      metadata: JSON.stringify({ orderCode, total: totalAmount }),
    },
  })

  return ok({ order })
}
