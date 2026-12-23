import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate, forbidden } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { safeUserSelect } from '@/lib/safe-user'
import { formatINR, percentOfPaise, sumPaise, toPaise } from '@/lib/money'
import { evaluateGate } from '@/lib/schedule-gate'
import { licenceBlockReason, pharmacyPublicSelect } from '@/lib/licence'
import { reserveStock, InsufficientStock } from '@/lib/stock'
import { randomUUID, randomInt } from 'crypto'
import { z } from 'zod'
import { parseBody, arraySchema, idSchema, longTextSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { resolveOrderItemPrice } from '@/lib/order-security'
import {
  checkoutFeesFromEnv,
  checkoutGstPaise,
  deliveryFeeForOrderPaise,
} from '@/lib/checkout-fees'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const createOrderHandlerBodySchema = z.object({
  items: arraySchema.min(1).max(50),
  fulfilmentType: scalarSchema.nullable().optional(),
  paymentMethod: z.string().trim().max(100).nullable().optional(),
  idempotencyKey: scalarSchema.nullable().optional(),
  prescriptionId: z.union([z.literal(''), idSchema]).nullable().optional(),
  couponCode: shortTextSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  deliveryAddress: scalarSchema.nullable().optional(),
  deliveryPincode: scalarSchema.nullable().optional(),
  pharmacyId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// Money: ALL amounts are paise (BigInt columns). Prices come ONLY from
// Inventory.sellingPrice/mrp (paise) — a client-sent pricePaise is a
// cross-check that must match the server price, never a price source.
// An item with no server price (unknown name, or catalogue medicine not
// stocked here) is hard-rejected (NON_CATALOGUE_ITEM / OUT_OF_STOCK);
// unknown medicines go through the medicine-request quote flow where the
// pharmacist sets the price server-side. Fees come from config
// (src/lib/checkout-fees: CHECKOUT_* env, defaults delivery Rs30,
// platform Rs10, GST 5%; free-delivery threshold optional). Coupon
// FLAT value / maxDiscount /
// minOrder are paise; PERCENTAGE value is percent-points.
//
// Schedule gate (PENDING flow): Schedule X items are rejected outright.
// Schedule H/H1 items without a VERIFIED prescription create the order
// with gateStatus=PENDING — it cannot be confirmed/dispensed until a
// pharmacist of that pharmacy approves (PATCH /orders/[id]/gate). Only a
// VERIFIED prescription BOUND to this patient + medicine + quantity +
// expiry auto-approves at creation; an unbound one stays PENDING.
//
// Pharmacy must be APPROVED with an unexpired licence, else rejected.
// Stock is reserved atomically in the same transaction (FEFO batch
// reservation or conditional Inventory decrement — see src/lib/stock.ts);
// insufficient stock rolls the whole order back. No delivery partner is
// fabricated: Delivery.partnerId stays null until assignment
// (POST /delivery/orders/[id]/assign).

const PAYMENT_METHODS = ['UPI', 'CARD', 'NETBANKING', 'COD']

const orderInclude = {
  items: true,
  patient: { include: { user: { select: safeUserSelect } } },
  pharmacy: { select: pharmacyPublicSelect },
  payment: {
    select: {
      id: true, amount: true, method: true, status: true, currency: true,
      razorpayOrderId: true, createdAt: true, updatedAt: true,
    },
  },
  delivery: {
    select: {
      id: true, partnerId: true, partnerName: true, partnerPhone: true,
      status: true, etaMinutes: true, createdAt: true, updatedAt: true,
    },
  },
  statusHistory: { orderBy: { createdAt: 'asc' as const } },
}

function clientPricePaise(it: any): bigint | null {
  if (it.pricePaise != null) {
    return Number.isSafeInteger(it.pricePaise) && it.pricePaise > 0 ? BigInt(it.pricePaise) : -1n
  }
  if (it.price != null && Number.isFinite(Number(it.price)) && Number(it.price) > 0) {
    return toPaise(Number(it.price))
  }
  return null
}

// POST /api/v1/orders/create
// Body: { pharmacyId, items: [{ medicineId?, medicineName, quantity,
//   pricePaise?, mrpPaise?, price?, mrp? }], fulfilmentType,
//   prescriptionId?, deliveryAddress?, deliveryPincode?, couponCode?,
//   idempotencyKey?, paymentMethod? }
// Server computes the final payable amount — never trust client totals.
async function createOrderHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!session.patientId) return forbidden('Patient authentication required')

  const parsedBody = await parseBody(req, createOrderHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { pharmacyId } = body
  const items: any[] = Array.isArray(body.items) ? body.items : []
  const fulfilmentType = body.fulfilmentType === 'PICKUP' ? 'PICKUP' : 'DELIVERY'
  const paymentMethod = PAYMENT_METHODS.includes(body.paymentMethod) ? body.paymentMethod : 'UPI'

  if (!pharmacyId) return badRequest('pharmacyId required')
  if (!items.length) return badRequest('At least one item required')
  if (items.length > 50) return badRequest('Too many items')

  // ---------- IDEMPOTENCY ----------
  // HIGH-20: checkout sends one stable key per pharmacy order
  // (`${checkoutKey}:${pharmacyId}`); retries/offline sync replay here
  // instead of duplicating. A key is bound to patient AND pharmacy —
  // reusing it for a different pharmacy is rejected, never replayed.
  const idempotencyKey: string =
    (body.idempotencyKey || '').toString().trim() || randomUUID()
  if (body.idempotencyKey) {
    if (idempotencyKey.length < 8 || idempotencyKey.length > 200) {
      return badRequest('Invalid idempotencyKey', 'INVALID_IDEMPOTENCY_KEY')
    }
    const existing = await db.order.findUnique({
      where: { idempotencyKey },
      include: orderInclude,
    })
    if (existing) {
      if (existing.patientId !== session.patientId) return notFound('Order not found')
      if (existing.pharmacyId !== pharmacyId) {
        return badRequest('idempotencyKey already used for a different pharmacy order', 'IDEMPOTENCY_KEY_REUSED')
      }
      return ok({ order: existing, idempotentReplay: true })
    }
  }

  // ---------- PHARMACY LICENCE GATE ----------
  const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
  if (!pharmacy) return badRequest('Pharmacy not found')
  const licenceBlock = licenceBlockReason(pharmacy, 'Pharmacy')
  if (licenceBlock) return badRequest(licenceBlock)

  // ---------- PRESCRIPTION (ownership-checked) ----------
  let prescription: any = null
  if (body.prescriptionId) {
    prescription = await db.prescription.findUnique({
      where: { id: body.prescriptionId },
      // Items + issuedAt/verifiedAt feed the schedule-gate binding check
      // (patient + medicine + quantity + expiry) for auto-approval.
      include: { items: { select: { medicineName: true, quantity: true, strength: true } } },
    })
    if (!prescription || prescription.patientId !== session.patientId) {
      return badRequest('Prescription not found for this patient')
    }
  }

  // ---------- ITEMS + PRICING (paise, integer-exact) ----------
  const orderItems: any[] = []
  const gateItems: any[] = []
  for (const it of items) {
    const qty = Number(it.quantity ?? 1)
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return badRequest('Invalid quantity')
    const medId: string | null = it.medicineId || null
    let resolvedMedicineId: string | null = medId
    let medName: string = (it.medicineName || '').toString().trim()
    let unitPricePaise: bigint
    let mrpPaise: bigint | null = null

    if (medId) {
      const inv = await db.inventory.findUnique({
        where: { pharmacyId_medicineId: { pharmacyId, medicineId: medId } },
        include: { medicine: true },
      })
      if (!inv) return badRequest(`Medicine ${medName || medId} not in pharmacy inventory`)
      if (inv.availabilityStatus === 'OUT_OF_STOCK' || inv.quantity < qty) {
        const batchStock = await db.pharmacyStock.aggregate({
          where: {
            pharmacyId,
            medicineBatch: { medicinePackage: { medicineId: medId } },
          },
          _sum: { quantity: true, reservedQuantity: true },
        })
        const batchAvailable =
          (batchStock._sum.quantity || 0) - (batchStock._sum.reservedQuantity || 0)
        if (batchAvailable < qty) return badRequest(`${inv.medicine.name} is out of stock`)
      }
      mrpPaise = inv.mrp
      medName = inv.medicine.name
      const priced = resolveOrderItemPrice({
        serverPricePaise: inv.sellingPrice,
        clientPricePaise: clientPricePaise(it),
      })
      if (!priced.ok) {
        return badRequest(`Price for ${medName} does not match the pharmacy catalogue price`, priced.code)
      }
      unitPricePaise = priced.pricePaise
      gateItems.push({ medicine: inv.medicine, medicineId: medId, medicineName: medName, quantity: qty })
    } else {
      if (!medName) return badRequest('medicineName required for non-catalogue items')
      // SECURITY (backend-only pricing/schedule): client-sent price/schedule
      // are NEVER trusted. Resolve the name against the catalogue; a match
      // uses DB schedule + this pharmacy's inventory price. No catalogue
      // match = no server price = hard reject below (audit item 10): gate
      // approval never re-prices, so a client-priced unknown item would be
      // charged at the client's number. Unknown medicines use the
      // medicine-request quote flow (pharmacist prices server-side).
      // Client schedule/prescriptionRequired are ignored.
      const catalogueMed = await db.medicine.findFirst({
        where: { name: { equals: medName, mode: 'insensitive' } },
      })
      const invRow = catalogueMed
        ? await db.inventory.findUnique({
            where: { pharmacyId_medicineId: { pharmacyId, medicineId: catalogueMed.id } },
          })
        : null
      if (catalogueMed && !invRow) {
        // Catalogue medicine not stocked at this pharmacy: it cannot be
        // ordered at a client-set price (report §9.4).
        return badRequest(`${catalogueMed.name} is out of stock at this pharmacy`, 'OUT_OF_STOCK')
      }
      if (invRow && catalogueMed) {
        mrpPaise = invRow.mrp
        resolvedMedicineId = catalogueMed.id
        medName = catalogueMed.name
        const priced = resolveOrderItemPrice({
          serverPricePaise: invRow.sellingPrice,
          clientPricePaise: clientPricePaise(it),
        })
        if (!priced.ok) {
          return badRequest(`Price for ${medName} does not match the pharmacy catalogue price`, priced.code)
        }
        unitPricePaise = priced.pricePaise
        if (invRow.availabilityStatus === 'OUT_OF_STOCK' || invRow.quantity < qty) {
          const batchStock = await db.pharmacyStock.aggregate({
            where: { pharmacyId, medicineBatch: { medicinePackage: { medicineId: catalogueMed.id } } },
            _sum: { quantity: true, reservedQuantity: true },
          })
          const batchAvailable = (batchStock._sum.quantity || 0) - (batchStock._sum.reservedQuantity || 0)
          if (batchAvailable < qty) return badRequest(`${catalogueMed.name} is out of stock`, 'OUT_OF_STOCK')
        }
      } else {
        // No server price exists for this item: hard gate, client
        // pricePaise/mrpPaise are never accepted as a price source.
        const priced = resolveOrderItemPrice({
          serverPricePaise: null,
          clientPricePaise: clientPricePaise(it),
        })
        if (!priced.ok) {
          return badRequest(
            `${medName} is not in this pharmacy's catalogue. Send a medicine request and the pharmacist will quote a price.`,
            priced.code,
          )
        }
        unitPricePaise = priced.pricePaise
      }
      gateItems.push({ medicine: catalogueMed, medicineId: resolvedMedicineId, medicineName: medName, quantity: qty })
    }
    orderItems.push({
      medicineId: resolvedMedicineId,
      medicineName: medName,
      quantity: qty,
      price: unitPricePaise,
      mrp: mrpPaise,
    })
  }

  // ---------- SCHEDULE GATE ----------
  const scheduleGate = evaluateGate(gateItems, prescription, { patientId: session.patientId })
  if (scheduleGate.gateStatus === 'REJECTED') return badRequest(scheduleGate.reason || 'Schedule X blocked')

  const medicineTotal = sumPaise(orderItems.map((i) => i.price * BigInt(i.quantity)))
  const fees = checkoutFeesFromEnv()
  const deliveryFee = deliveryFeeForOrderPaise(fees, fulfilmentType, medicineTotal)
  const platformFee = BigInt(fees.platformFeePaise)
  const taxAmount = checkoutGstPaise(fees, medicineTotal)
  let discountAmount = 0n
  let couponRecord: any = null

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
    if (coupon.pharmacyId && coupon.pharmacyId !== pharmacyId) {
      return badRequest(`Coupon ${code} not valid for this pharmacy`)
    }
    if (medicineTotal < coupon.minOrder) {
      return badRequest(`Coupon ${code} requires minimum order of ${formatINR(coupon.minOrder)}`)
    }
    // Personal referral coupons are owner-bound (marker set at creation in
    // referrals POST; legacy predictable REFERRAL-<suffix> coupons have no
    // marker and fail closed) — same rule as coupons/validate + redeem.
    if (coupon.category === 'REFERRAL') {
      const owner = /\[owner:([^\]]+)\]/.exec(coupon.description ?? '')?.[1]
      if (!owner || owner !== session.userId) {
        return badRequest(`Coupon ${code} not valid for this account`, 'COUPON_OWNER_MISMATCH')
      }
    }
    if (coupon.category === 'NEW_USER') {
      const previousOrders = await db.order.count({
        where: {
          patient: { userId: session.userId },
          status: { in: ['DELIVERED', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'] },
        },
      })
      if (previousOrders > 0) return badRequest(`Coupon ${code} only valid on your first order`)
    }
    if (coupon.type === 'PERCENTAGE') {
      discountAmount = percentOfPaise(medicineTotal, Number(coupon.value))
      if (coupon.maxDiscount != null && discountAmount > coupon.maxDiscount) {
        discountAmount = coupon.maxDiscount
      }
    } else if (coupon.type === 'FLAT') {
      discountAmount = coupon.value < medicineTotal ? coupon.value : medicineTotal
    } else if (coupon.type === 'FREE_DELIVERY') {
      discountAmount = deliveryFee
    } else {
      return badRequest(`Coupon ${code} has an unknown type`)
    }
    const cap = medicineTotal + deliveryFee
    if (discountAmount > cap) discountAmount = cap
    couponRecord = coupon
  }

  const totalAmount = medicineTotal + deliveryFee + platformFee + taxAmount - discountAmount
  const pricingSnapshot = JSON.stringify({
    unit: 'paise',
    medicineTotal: Number(medicineTotal),
    deliveryFee: Number(deliveryFee),
    platformFee: Number(platformFee),
    taxAmount: Number(taxAmount),
    discountAmount: Number(discountAmount),
    totalAmount: Number(totalAmount),
    gateStatus: scheduleGate.gateStatus,
    highestSchedule: scheduleGate.highestSchedule,
  })

  // ---------- ATOMIC CREATION ----------
  let order: any = null
  for (let attempt = 0; attempt < 3 && !order; attempt++) {
    const orderCode = `ORD-${randomInt(100000, 1000000)}`
    try {
      order = await db.$transaction(async (tx: any) => {
        const created = await tx.order.create({
          data: {
            orderCode,
            idempotencyKey,
            patientId: session.patientId!,
            pharmacyId,
            status: 'REQUESTED',
            fulfilmentType,
            medicineTotal,
            deliveryFee,
            platformFee,
            taxAmount,
            discountAmount,
            totalAmount,
            pricingSnapshot,
            prescriptionId: prescription?.id || null,
            gateStatus: scheduleGate.gateStatus,
            approvedByPharmacistId:
              scheduleGate.gateStatus === 'APPROVED' ? prescription?.verifiedByPharmacistId || null : null,
            approvedAt: scheduleGate.gateStatus === 'APPROVED' ? new Date() : null,
            notes: body.notes || null,
            deliveryAddress: body.deliveryAddress || null,
            deliveryPincode: body.deliveryPincode || null,
            items: { create: orderItems },
            statusHistory: { create: [{ status: 'REQUESTED', actorId: session.userId }] },
            payment: {
              create: { amount: totalAmount, method: paymentMethod, status: 'PENDING', currency: 'INR' },
            },
            delivery:
              fulfilmentType === 'DELIVERY'
                ? {
                    create: {
                      status: 'ASSIGNED',
                      partnerId: null,
                      partnerName: null,
                      partnerPhone: null,
                      // ETA ghado mat: approval/partner se pehle koi
                      // asal ETA nahi hota (re-audit 2026-12-21).
                      // Partner assign / location estimate hi bharta hai.
                      etaMinutes: null,
                      otp: String(randomInt(1000, 10000)),
                    },
                  }
                : undefined,
          },
          include: orderInclude,
        })

        await reserveStock(tx, {
          pharmacyId,
          orderId: created.id,
          items: orderItems,
          pharmacyOwnerUserId: pharmacy.userId,
          actorId: session.userId,
        })

        if (couponRecord) {
          const bumped = await tx.coupon.updateMany({
            where: { id: couponRecord.id, usageCount: { lt: couponRecord.usageLimit } },
            data: { usageCount: { increment: 1 } },
          })
          if (bumped.count !== 1) throw new Error('COUPON_EXHAUSTED')
          // HIGH-20: single redemption. A coupon already redeemed by this
          // user (e.g. sent to every pharmacy order in a multi-pharmacy
          // checkout, or raced in parallel) must NOT discount again or
          // bump usage again — roll the whole order back. (Schema has
          // @@unique([couponId, userId]); perUserLimit > 1 needs that
          // relaxed to an index — see coordinator schema proposal.)
          const existingRedemption = await tx.couponRedemption.findUnique({
            where: { couponId_userId: { couponId: couponRecord.id, userId: session.userId } },
          })
          if (existingRedemption && existingRedemption.orderId !== created.id) {
            throw new Error('COUPON_ALREADY_REDEEMED')
          }
          if (!existingRedemption) {
            await tx.couponRedemption.create({
              data: {
                couponId: couponRecord.id,
                userId: session.userId,
                orderId: created.id,
                discountedAmount: discountAmount,
              },
            })
          }
        }
        return created
      })
    } catch (e: any) {
      if (e instanceof InsufficientStock) return badRequest(e.message)
      if (e?.message === 'COUPON_EXHAUSTED') return badRequest('Coupon usage limit reached')
      if (e?.message === 'COUPON_ALREADY_REDEEMED') {
        return badRequest('Coupon has already been redeemed', 'COUPON_ALREADY_REDEEMED')
      }
      if (e?.code === 'P2002') {
        const existing = await db.order.findUnique({
          where: { idempotencyKey },
          include: orderInclude,
        })
        if (existing && existing.patientId === session.patientId && existing.pharmacyId === pharmacyId) {
          return ok({ order: existing, idempotentReplay: true })
        }
        if (existing && existing.patientId === session.patientId) {
          return badRequest('idempotencyKey already used for a different pharmacy order', 'IDEMPOTENCY_KEY_REUSED')
        }
        continue
      }
      throw e
    }
  }
  if (!order) return badRequest('Could not create order, please retry')

  // ---------- POST-COMMIT SIDE EFFECTS ----------
  if (pharmacy.userId) {
    await db.notification.create({
      data: {
        userId: pharmacy.userId,
        type: scheduleGate.gateStatus === 'PENDING' ? 'ORDER_GATE_PENDING' : 'ORDER_CONFIRMED',
        title: scheduleGate.gateStatus === 'PENDING' ? 'New Order — Pharmacist Approval Needed' : 'New Order',
        message:
          `Order ${order.orderCode} from ${session.name}. Total ${formatINR(totalAmount)}.` +
          (scheduleGate.gateStatus === 'PENDING' ? ` ${scheduleGate.reason}` : ''),
        data: JSON.stringify({ orderId: order.id, orderCode: order.orderCode, gateStatus: scheduleGate.gateStatus }),
      },
    })
  }
  await relay({
    channel: channels.pharmacy(pharmacyId),
    event: events.NOTIFICATION,
    payload: { type: 'ORDER_CREATED', orderId: order.id, orderCode: order.orderCode, gateStatus: scheduleGate.gateStatus },
  })
  await relay({
    channel: channels.order(order.id),
    event: events.ORDER_STATUS,
    payload: { orderId: order.id, status: 'REQUESTED', gateStatus: scheduleGate.gateStatus },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'ORDER_CREATED',
      resourceType: 'Order',
      resourceId: order.id,
      metadata: JSON.stringify({
        orderCode: order.orderCode,
        totalPaise: Number(totalAmount),
        gateStatus: scheduleGate.gateStatus,
        highestSchedule: scheduleGate.highestSchedule,
        idempotencyKey,
      }),
    },
  })

  void emitEvent({ event: 'order_created', aggregateType: 'order', aggregateId: order.id, actorId: session.userId, metadata: { status: order.status, itemCount: order.items?.length ?? 0 } })
  return ok({ order, idempotencyKey, gateStatus: scheduleGate.gateStatus, gateReason: scheduleGate.reason })
}

export const POST = withObservability({ name: 'orders.create' }, createOrderHandler)
