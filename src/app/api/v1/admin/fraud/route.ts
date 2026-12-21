import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, roleGate } from '@/lib/api'
import { formatINR, percentOfPaise } from '@/lib/money'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

interface FraudSignal {
  type: 'ORDER' | 'PHARMACY' | 'PRESCRIPTION' | 'PAYMENT' | 'ACCOUNT'
  severity: 'HIGH' | 'MEDIUM' | 'LOW'
  target: string // target name/id
  targetType: string // PATIENT | PHARMACY | PRESCRIPTION | PAYMENT | USER
  targetId: string
  value: string
  details: Record<string, any>
  createdAt: string
}

// GET /api/v1/admin/fraud — aggregate rule-based fraud signals
async function GETHandler(req: NextRequest) {
  const { roleGate } = await import('@/lib/api')
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const signals: FraudSignal[] = []
  const now = new Date()
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  // ---- ORDER signals ----
  const recentOrders = await db.order.findMany({
    where: { createdAt: { gte: dayAgo } },
    take: 1000,
    select: { id: true, patientId: true, totalAmount: true, status: true, createdAt: true },
  })
  const byPatient24h = new Map<string, typeof recentOrders>()
  for (const o of recentOrders) {
    const arr = byPatient24h.get(o.patientId) ?? []
    arr.push(o)
    byPatient24h.set(o.patientId, arr)
  }
  // 1. >10 orders in 24h from same patient
  for (const [patientId, orders] of byPatient24h.entries()) {
    if (orders.length > 10) {
      const patient = await db.patient.findUnique({ where: { id: patientId }, include: { user: { select: safeUserSelect } } })
      signals.push({
        type: 'ORDER', severity: 'HIGH',
        target: patient?.user?.name || patientId, targetType: 'PATIENT', targetId: patientId,
        value: `${orders.length} orders in 24h`,
        details: { orderCount: orders.length, totalValuePaise: Number(orders.reduce((sum: bigint, o: any) => sum + o.totalAmount, 0n)), orderIds: orders.map((o) => o.id) },
        createdAt: new Date().toISOString(),
      })
    }
  }
  // 2. Single order > Rs10,000 (1,000,000 paise)
  for (const o of recentOrders) {
    if (o.totalAmount > 1000000n) {
      const patient = await db.patient.findUnique({ where: { id: o.patientId }, include: { user: { select: safeUserSelect } } })
      signals.push({
        type: 'ORDER', severity: 'MEDIUM',
        target: patient?.user?.name || o.patientId, targetType: 'PATIENT', targetId: o.patientId,
        value: `Single order ${formatINR(o.totalAmount)}`,
        details: { orderId: o.id, totalAmountPaise: Number(o.totalAmount), status: o.status },
        createdAt: o.createdAt.toISOString(),
      })
    }
  }
  // 3. >3 cancelled orders in 7 days
  const recentCancelled = await db.order.findMany({
    where: { status: 'CANCELLED', createdAt: { gte: weekAgo } },
    select: { id: true, patientId: true, totalAmount: true, createdAt: true },
  })
  const cancelsByPatient = new Map<string, typeof recentCancelled>()
  for (const o of recentCancelled) {
    const arr = cancelsByPatient.get(o.patientId) ?? []
    arr.push(o)
    cancelsByPatient.set(o.patientId, arr)
  }
  for (const [patientId, orders] of cancelsByPatient.entries()) {
    if (orders.length > 3) {
      const patient = await db.patient.findUnique({ where: { id: patientId }, include: { user: { select: safeUserSelect } } })
      signals.push({
        type: 'ORDER', severity: 'MEDIUM',
        target: patient?.user?.name || patientId, targetType: 'PATIENT', targetId: patientId,
        value: `${orders.length} cancelled orders in 7d`,
        details: { cancelledCount: orders.length, orderIds: orders.map((o) => o.id) },
        createdAt: new Date().toISOString(),
      })
    }
  }

  // ---- PHARMACY signals ----
  // 4. Rating drop >1 in 30 days
  const recentReviews = await db.review.findMany({
    where: { targetType: 'PHARMACY', createdAt: { gte: monthAgo } },
    select: { targetId: true, rating: true, createdAt: true },
  })
  const olderReviews = await db.review.findMany({
    where: { targetType: 'PHARMACY', createdAt: { lt: monthAgo } },
    select: { targetId: true, rating: true },
  })
  const recentSum = new Map<string, number>()
  const recentCount = new Map<string, number>()
  for (const r of recentReviews) {
    recentSum.set(r.targetId, (recentSum.get(r.targetId) ?? 0) + r.rating)
    recentCount.set(r.targetId, (recentCount.get(r.targetId) ?? 0) + 1)
  }
  const olderSum = new Map<string, number>()
  const olderCount = new Map<string, number>()
  for (const r of olderReviews) {
    olderSum.set(r.targetId, (olderSum.get(r.targetId) ?? 0) + r.rating)
    olderCount.set(r.targetId, (olderCount.get(r.targetId) ?? 0) + 1)
  }
  for (const [pharmacyId, sum] of recentSum.entries()) {
    const cnt = recentCount.get(pharmacyId) ?? 1
    const recentRating = sum / cnt
    const oSum = olderSum.get(pharmacyId) ?? 0
    const oCnt = olderCount.get(pharmacyId) ?? 0
    if (oCnt > 0) {
      const olderRating = oSum / oCnt
      if (olderRating - recentRating > 1) {
        const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
        signals.push({
          type: 'PHARMACY', severity: 'HIGH',
          target: pharmacy?.name || pharmacyId, targetType: 'PHARMACY', targetId: pharmacyId,
          value: `Rating dropped ${olderRating.toFixed(1)} → ${recentRating.toFixed(1)}`,
          details: { olderRating, recentRating, olderCount: oCnt, recentCount: cnt },
          createdAt: new Date().toISOString(),
        })
      }
    }
  }
  // 5. >5 unfulfilled orders in 7 days
  const weekOrders = await db.order.findMany({
    where: { createdAt: { gte: weekAgo } },
    select: { id: true, pharmacyId: true, status: true },
  })
  const unfulfilled = weekOrders.filter((o) => ['REJECTED', 'FAILED', 'EXPIRED'].includes(o.status))
  const byPharmacy = new Map<string, number>()
  for (const o of unfulfilled) byPharmacy.set(o.pharmacyId, (byPharmacy.get(o.pharmacyId) ?? 0) + 1)
  for (const [pharmacyId, count] of byPharmacy.entries()) {
    if (count > 5) {
      const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
      signals.push({
        type: 'PHARMACY', severity: 'MEDIUM',
        target: pharmacy?.name || pharmacyId, targetType: 'PHARMACY', targetId: pharmacyId,
        value: `${count} unfulfilled orders in 7d`,
        details: { unfulfilledCount: count },
        createdAt: new Date().toISOString(),
      })
    }
  }
  // 6. Suspicious pricing — selling >30% below MRP
  const inventory = await db.inventory.findMany({
    where: { quantity: { gt: 0 } },
    select: { id: true, pharmacyId: true, medicineId: true, mrp: true, sellingPrice: true },
  })
  const suspiciousPrices = inventory.filter((i: any) => i.mrp > 0n && i.sellingPrice < percentOfPaise(i.mrp, 70))
  const byPharmacyPrice = new Map<string, { items: typeof suspiciousPrices; meds: Set<string> }>()
  for (const inv of suspiciousPrices) {
    const e = byPharmacyPrice.get(inv.pharmacyId) ?? { items: [], meds: new Set<string>() }
    e.items.push(inv)
    e.meds.add(inv.medicineId)
    byPharmacyPrice.set(inv.pharmacyId, e)
  }
  for (const [pharmacyId, e] of byPharmacyPrice.entries()) {
    if (e.items.length > 0) {
      const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
      signals.push({
        type: 'PHARMACY', severity: 'MEDIUM',
        target: pharmacy?.name || pharmacyId, targetType: 'PHARMACY', targetId: pharmacyId,
        value: `${e.items.length} items >30% below MRP`,
        details: { items: e.items.length, distinctMedicines: e.meds.size, inventoryIds: e.items.map((x) => x.id).slice(0, 20) },
        createdAt: new Date().toISOString(),
      })
    }
  }

  // ---- PRESCRIPTION signals ----
  // 7. Same prescription reused >3 times
  const ordersWithRx = await db.order.findMany({
    where: { prescriptionId: { not: null } },
    select: { id: true, prescriptionId: true, patientId: true, status: true },
  })
  const rxUsage = new Map<string, typeof ordersWithRx>()
  for (const o of ordersWithRx) {
    if (!o.prescriptionId) continue
    const arr = rxUsage.get(o.prescriptionId) ?? []
    arr.push(o)
    rxUsage.set(o.prescriptionId, arr)
  }
  for (const [rxId, orders] of rxUsage.entries()) {
    if (orders.length > 3) {
      const rx = await db.prescription.findUnique({ where: { id: rxId }, include: { patient: { include: { user: { select: safeUserSelect } } } } })
      signals.push({
        type: 'PRESCRIPTION', severity: 'HIGH',
        target: rx?.patient?.user?.name || rxId, targetType: 'PRESCRIPTION', targetId: rxId,
        value: `Prescription used ${orders.length} times`,
        details: { orderCount: orders.length, orderIds: orders.map((o) => o.id), patientId: orders[0].patientId },
        createdAt: new Date().toISOString(),
      })
    }
  }
  // 8. Prescription with no doctor signature
  const rxs = await db.prescription.findMany({
    where: { doctorId: null, OR: [{ doctorName: null }, { doctorName: '' }] },
    select: { id: true, patientId: true, createdAt: true },
    take: 50,
  })
  for (const rx of rxs) {
    const patient = await db.patient.findUnique({ where: { id: rx.patientId }, include: { user: { select: safeUserSelect } } })
    signals.push({
      type: 'PRESCRIPTION', severity: 'LOW',
      target: patient?.user?.name || rx.patientId, targetType: 'PRESCRIPTION', targetId: rx.id,
      value: 'No doctor signature on Rx',
      details: { prescriptionId: rx.id, patientId: rx.patientId },
      createdAt: rx.createdAt.toISOString(),
    })
  }
  // 9. Rx uploaded but never verified (proxy for OCR mismatch — pharmacist bypassing verification)
  const recentRxs = await db.prescription.findMany({
    where: { createdAt: { gte: monthAgo }, status: 'UPLOADED' },
    select: { id: true, patientId: true, createdAt: true },
    take: 50,
  })
  for (const rx of recentRxs) {
    const patient = await db.patient.findUnique({ where: { id: rx.patientId }, include: { user: { select: safeUserSelect } } })
    signals.push({
      type: 'PRESCRIPTION', severity: 'LOW',
      target: patient?.user?.name || rx.patientId, targetType: 'PRESCRIPTION', targetId: rx.id,
      value: 'Rx uploaded but never verified',
      details: { prescriptionId: rx.id, patientId: rx.patientId, status: 'UPLOADED' },
      createdAt: rx.createdAt.toISOString(),
    })
  }

  // ---- PAYMENT signals ----
  // 10. >5 failed payment attempts in 24h on same order
  const recentPayments = await db.payment.findMany({
    where: { createdAt: { gte: dayAgo } },
    select: { id: true, orderId: true, status: true, amount: true },
  })
  const failedPayments = recentPayments.filter((p) => p.status === 'FAILED')
  const failedByOrder = new Map<string, number>()
  for (const p of failedPayments) failedByOrder.set(p.orderId, (failedByOrder.get(p.orderId) ?? 0) + 1)
  for (const [orderId, count] of failedByOrder.entries()) {
    if (count >= 5) {
      const order = await db.order.findUnique({ where: { id: orderId }, include: { patient: { include: { user: { select: safeUserSelect } } } } })
      signals.push({
        type: 'PAYMENT', severity: 'HIGH',
        target: order?.patient?.user?.name || orderId, targetType: 'PAYMENT', targetId: orderId,
        value: `${count} failed payment attempts in 24h`,
        details: { orderId, failedAttempts: count },
        createdAt: new Date().toISOString(),
      })
    }
  }
  // 11. Failed-payment rate >10% per pharmacy in 7 days
  const weekPayments = await db.payment.findMany({
    where: { createdAt: { gte: weekAgo } },
    select: { id: true, orderId: true, status: true },
  })
  const weekOrdersForPay = await db.order.findMany({
    where: { createdAt: { gte: weekAgo } },
    take: 1000,
    select: { id: true, pharmacyId: true },
  })
  const orderToPharmacy = new Map<string, string>()
  for (const o of weekOrdersForPay) orderToPharmacy.set(o.id, o.pharmacyId)
  const payByPharmacy = new Map<string, { total: number; failed: number }>()
  for (const p of weekPayments) {
    const pid = orderToPharmacy.get(p.orderId)
    if (!pid) continue
    const e = payByPharmacy.get(pid) ?? { total: 0, failed: 0 }
    e.total += 1
    if (p.status === 'FAILED') e.failed += 1
    payByPharmacy.set(pid, e)
  }
  for (const [pharmacyId, e] of payByPharmacy.entries()) {
    if (e.total >= 10) {
      const rate = (e.failed / e.total) * 100
      if (rate > 10) {
        const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId } })
        signals.push({
          type: 'PAYMENT', severity: 'HIGH',
          target: pharmacy?.name || pharmacyId, targetType: 'PHARMACY', targetId: pharmacyId,
          value: `Failed payment rate ${rate.toFixed(1)}% (7d)`,
          details: { total: e.total, failed: e.failed, rate: Number(rate.toFixed(2)) },
          createdAt: new Date().toISOString(),
        })
      }
    }
  }

  // ---- ACCOUNT signals ----
  // 12. Rapid registration from same email domain (skip public domains)
  const recentUsers = await db.user.findMany({
    where: { createdAt: { gte: dayAgo } },
    take: 1000,
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  })
  const byDomain = new Map<string, typeof recentUsers>()
  for (const u of recentUsers) {
    const dom = (u.email.split('@')[1] || '').toLowerCase()
    if (!dom) continue
    const arr = byDomain.get(dom) ?? []
    arr.push(u)
    byDomain.set(dom, arr)
  }
  for (const [dom, users] of byDomain.entries()) {
    if (['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'example.com'].includes(dom)) continue
    if (users.length > 3) {
      signals.push({
        type: 'ACCOUNT', severity: 'MEDIUM',
        target: dom, targetType: 'USER', targetId: dom,
        value: `${users.length} signups from @${dom} in 24h`,
        details: { domain: dom, userIds: users.map((u) => u.id), names: users.map((u) => u.name).slice(0, 10) },
        createdAt: new Date().toISOString(),
      })
    }
  }
  // 13. Locked accounts
  const locked = await db.user.findMany({
    where: { lockedUntil: { gt: now } },
    take: 1000,
    select: { id: true, email: true, name: true, failedLoginAttempts: true, lockedUntil: true },
  })
  for (const u of locked) {
    signals.push({
      type: 'ACCOUNT', severity: 'LOW',
      target: u.email, targetType: 'USER', targetId: u.id,
      value: `Account locked (${u.failedLoginAttempts} failed attempts)`,
      details: { email: u.email, failedAttempts: u.failedLoginAttempts, lockedUntil: u.lockedUntil?.toISOString() },
      createdAt: new Date().toISOString(),
    })
  }

  const sevRank = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const
  signals.sort((a, b) => sevRank[a.severity] - sevRank[b.severity])

  return ok({
    signals,
    summary: {
      total: signals.length,
      high: signals.filter((s) => s.severity === 'HIGH').length,
      medium: signals.filter((s) => s.severity === 'MEDIUM').length,
      low: signals.filter((s) => s.severity === 'LOW').length,
      byType: {
        ORDER: signals.filter((s) => s.type === 'ORDER').length,
        PHARMACY: signals.filter((s) => s.type === 'PHARMACY').length,
        PRESCRIPTION: signals.filter((s) => s.type === 'PRESCRIPTION').length,
        PAYMENT: signals.filter((s) => s.type === 'PAYMENT').length,
        ACCOUNT: signals.filter((s) => s.type === 'ACCOUNT').length,
      },
    },
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
