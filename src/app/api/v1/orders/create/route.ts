import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID } from 'crypto'

export const runtime = 'nodejs'

// POST /api/v1/orders/create
// Body: {
//   pharmacyId,
//   items: [{ medicineId?, medicineName, quantity, price, mrp? }],
//   fulfilmentType ('DELIVERY'|'PICKUP'),
//   prescriptionId?,
//   deliveryAddress?, deliveryPincode?,
//   couponCode?,
//   idempotencyKey? (optional; if matched with existing Order.idempotencyKey, return that order)
//   paymentMethod?
// }
// Server computes the final payable amount — never trust client totals.
// Order + items + statusHistory + payment + delivery are created atomically
// inside a single `db.$transaction()` so any sub-operation failure rolls
// everything back.
async function createOrderHandler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const body = await req.json().catch(() => ({} as any))
  const { pharmacyId } = body
  const items: any[] = Array.isArray(body.items) ? body.items : []
  const fulfilmentType = body.fulfilmentType === 'PICKUP' ? 'PICKUP' : 'DELIVERY'

  if (!pharmacyId) return badRequest('pharmacyId required')
  if (!items.length) return badRequest('At least one item required')

  // ---------- IDEMPOTENCY ----------
  // Client may send an idempotencyKey to prevent duplicate order creation
  // (e.g. on a retry). If provided and we find an existing Order with the
  // same key, return that order instead of creating a new one.
  let idempotencyKey: string | undefined =
    (body.idempotencyKey || '').toString().trim() || undefined
  if (idempotencyKey) {
    const existing = await db.order.findUnique({
      where: { idempotencyKey },
      include: {
        items: true,
        patient: { include: { user: true } },
        pharmacy: true,
        payment: true,
        delivery: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    })
    if (existing) {
      // Idempotent replay — return the original order without re-running side effects.
      return ok({ order: existing, idempotentReplay: true })
    }
  } else {
    // Client did not provide a key — generate one so the response can carry it
    // and clients can replay safely later.
    idempotencyKey = randomUUID()
  }

  // ---------- VALIDATION (outside the transaction — cheap reads) ----------
  const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
  if (!pharmacy || pharmacy.verificationStatus !== 'APPROVED') return badRequest('Pharmacy not approved')

  // Validate against inventory for each item.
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

  // ---------- PRICING (server-authoritative) ----------
  const deliveryFee = fulfilmentType === 'PICKUP' ? 0 : 30
  const platformFee = 10
  const taxAmount = Math.round(medicineTotal * 0.05 * 100) / 100 // 5% GST for demo
  let discountAmount = 0
  let couponRecord: any = null

  // Validate the coupon (if provided) using the canonical Coupon table
  if (body.couponCode) {
    const code = String(body.couponCode).trim().toUpperCase()
    const coupon = await db.coupon.findUnique({ where: { code }, include: { redemptions: true } })
    if (!coupon || !coupon.active) return badRequest(`Coupon ${code} is invalid or expired`)
    const now = new Date()
    if (coupon.validFrom && coupon.validFrom > now) return badRequest(`Coupon ${code} is not yet active`)
    if (coupon.validUntil && coupon.validUntil < now) return badRequest(`Coupon ${code} has expired`)
    if (coupon.usageCount >= coupon.usageLimit) return badRequest(`Coupon ${code} usage limit reached`)
    const userRedemptions = coupon.redemptions.filter((r: any) => r.userId === session.userId)
    if (userRedemptions.length >= coupon.perUserLimit) return badRequest(`Coupon ${code} already used by you`)
    if (coupon.pharmacyId && coupon.pharmacyId !== pharmacyId) return badRequest(`Coupon ${code} not valid for this pharmacy`)
    if (medicineTotal < coupon.minOrder) return badRequest(`Coupon ${code} requires minimum order of ₹${coupon.minOrder}`)

    // NEW_USER category: enforce first-order rule
    if (coupon.category === 'NEW_USER') {
      const previousOrders = await db.order.count({
        where: {
          patient: { userId: session.userId },
          status: { in: ['DELIVERED', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'] },
        },
      })
      if (previousOrders > 0) return badRequest(`Coupon ${code} only valid on your first order`)
    }

    // Compute discount
    if (coupon.type === 'PERCENTAGE') {
      discountAmount = Math.round((medicineTotal * coupon.value) / 100 * 100) / 100
      if (coupon.maxDiscount && discountAmount > coupon.maxDiscount) {
        discountAmount = coupon.maxDiscount
      }
    } else if (coupon.type === 'FLAT') {
      discountAmount = Math.min(coupon.value, medicineTotal)
    } else if (coupon.type === 'FREE_DELIVERY') {
      discountAmount = deliveryFee // waive delivery fee
    }
    // Cap to medicine total (no negative totals)
    discountAmount = Math.min(discountAmount, medicineTotal + deliveryFee)
    couponRecord = coupon
  }

  const totalAmount = Math.round((medicineTotal + deliveryFee + platformFee + taxAmount - discountAmount) * 100) / 100

  const orderCode = `ORD-${Math.floor(100000 + Math.random() * 899999)}`
  const pricingSnapshot = JSON.stringify({ medicineTotal, deliveryFee, platformFee, taxAmount, discountAmount, totalAmount })

  // ---------- ATOMIC CREATION (transaction) ----------
  // Order + items + statusHistory + payment + delivery are created atomically.
  // If any sub-operation fails, the whole order creation rolls back — no
  // orphan payments or deliveries left behind.
  const order = await db.$transaction(async (tx) => {
    return await tx.order.create({
      data: {
        orderCode,
        idempotencyKey,
        patientId: session.patientId!,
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
  })

  // ---------- POST-COMMIT SIDE EFFECTS ----------
  // Notifications + realtime + audit live outside the transaction so a transient
  // realtime outage cannot roll back a committed order.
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

  // Record coupon redemption (atomic increment)
  if (couponRecord) {
    try {
      const existingRedemption = await db.couponRedemption.findUnique({
        where: { couponId_userId: { couponId: couponRecord.id, userId: session.userId } },
      })
      if (!existingRedemption) {
        await db.$transaction(async (tx) => {
          await tx.couponRedemption.create({
            data: {
              couponId: couponRecord.id,
              userId: session.userId,
              orderId: order.id,
              discountedAmount: discountAmount,
            },
          })
          await tx.coupon.update({
            where: { id: couponRecord.id },
            data: { usageCount: { increment: 1 } },
          })
        })
        await db.auditLog.create({
          data: {
            actorId: session.userId,
            actorRole: session.role,
            action: 'COUPON_REDEEMED',
            resourceType: 'Coupon',
            resourceId: couponRecord.id,
            metadata: JSON.stringify({ code: couponRecord.code, orderId: order.id, discountedAmount }),
          },
        })
      }
    } catch (e: any) {
      // Best-effort: don't fail the order over a coupon redemption issue
      console.error('[orders.create] coupon redemption failed:', e?.message)
    }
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
      metadata: JSON.stringify({ orderCode, total: totalAmount, idempotencyKey }),
    },
  })

  return ok({ order, idempotencyKey })
}

export const POST = withObservability({ name: 'orders.create' }, createOrderHandler)
