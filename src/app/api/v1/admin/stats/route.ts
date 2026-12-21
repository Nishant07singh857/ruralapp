import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseQuery, intStringSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  days: intStringSchema.optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/stats?days=30 — platform-wide KPIs + REAL funnel.
//
// Funnel honesty: every step is a real count in the window, either from
// DomainEvent rows (src/lib/analytics.ts emitEvent) or from the entity
// tables themselves. There is NO mock/estimated step. `searches` reads
// search_performed events, so it is 0 until the search route emits
// (insertion point listed in Worker E report) — the UI labels the
// source per step and shows an honest empty state instead of inventing
// numbers. No PHI: counts only, no patient/medicine identifiers.
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response

  const daysParam = Number(req.nextUrl.searchParams.get('days') || 30)
  const days = Number.isFinite(daysParam) ? Math.min(90, Math.max(1, Math.trunc(daysParam))) : 30
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

  const [
    users, patients, doctors, pharmacies, medicines, orders,
    approvedPharmacies, pendingPharmacies, openRequests, paymentsAgg,
    ordersByStatusRaw, recentOrders, recentPayments, orderItemsAgg,
    eventCountsRaw, requestsInWindow, responsesInWindow, ordersInWindow,
    paidInWindow, deliveredInWindow, geoRaw, avgDeliveryRaw,
  ] = await Promise.all([
    db.user.count(),
    db.patient.count(),
    db.doctor.count(),
    db.pharmacy.count(),
    db.medicine.count(),
    db.order.count(),
    db.pharmacy.count({ where: { verificationStatus: 'APPROVED' } }),
    db.pharmacy.count({ where: { verificationStatus: 'PENDING' } }),
    db.medicineRequest.count({ where: { status: { in: ['OPEN', 'RESPONDED'] } } }),
    db.payment.aggregate({ _sum: { amount: true }, where: { status: 'SUCCESS' } }),
    db.order.groupBy({ by: ['status'], _count: true }),
    db.order.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
    db.payment.findMany({
      where: { status: 'SUCCESS', createdAt: { gte: sevenDaysAgo } },
      select: { amount: true, createdAt: true },
    }),
    db.$queryRaw`SELECT "medicineName" AS name, SUM("quantity")::int AS qty,
        SUM("price" * "quantity") AS "revenuePaise"
      FROM "OrderItem" GROUP BY "medicineName"
      ORDER BY SUM("quantity") DESC LIMIT 15`,
    db.domainEvent.groupBy({
      by: ['eventType'],
      where: { createdAt: { gte: since } },
      _count: true,
    }),
    db.medicineRequest.count({ where: { createdAt: { gte: since } } }),
    db.pharmacyResponse.count({ where: { createdAt: { gte: since } } }),
    db.order.count({ where: { createdAt: { gte: since } } }),
    db.payment.count({ where: { status: 'SUCCESS', createdAt: { gte: since } } }),
    db.order.count({ where: { status: 'DELIVERED', updatedAt: { gte: since } } }),
    db.pharmacy.groupBy({ by: ['city'], _count: true, orderBy: { _count: { city: 'desc' } }, take: 12 }),
    // Real average delivery duration (assignment -> delivered), minutes.
    db.$queryRaw`SELECT AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt")) / 60)::float AS "avgMinutes",
        COUNT(*)::int AS n
      FROM "Delivery" WHERE "status" = 'DELIVERED' AND "updatedAt" >= ${since}`,
  ])

  // All money below is paise.
  const revenuePaise = Number(paymentsAgg._sum.amount || 0n)
  const ordersByStatus = Object.fromEntries(ordersByStatusRaw.map((r) => [r.status, r._count]))
  const eventCounts = Object.fromEntries(eventCountsRaw.map((r) => [r.eventType, r._count]))

  const dailyRevenue: Record<string, number> = {}
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
    dailyRevenue[d.toISOString().slice(0, 10)] = 0
  }
  for (const p of recentPayments) {
    const key = p.createdAt.toISOString().slice(0, 10)
    if (key in dailyRevenue) dailyRevenue[key] += Number(p.amount)
  }

  const topMedicines = (orderItemsAgg as any[])
    .map((it) => ({
      name: it.name,
      qty: Number(it.qty || 0),
      revenuePaise: Number(it.revenuePaise || 0),
      revenue: Number(it.revenuePaise || 0), // paise (legacy field name)
    }))
    .sort((a, b) => b.revenuePaise - a.revenuePaise)
    .slice(0, 8)

  // Real funnel steps. `source` tells the UI exactly where each count
  // came from; conversion is null when the previous step is 0 (never a
  // fabricated percentage).
  const stepDefs = [
    { key: 'searches', label: 'Searches', value: eventCounts['search_performed'] || 0, source: 'DomainEvent:search_performed' },
    { key: 'requests', label: 'Medicine Requests', value: requestsInWindow, source: 'MedicineRequest.createdAt' },
    { key: 'responses', label: 'Pharmacy Responses', value: responsesInWindow, source: 'PharmacyResponse.createdAt' },
    { key: 'orders', label: 'Orders', value: ordersInWindow, source: 'Order.createdAt' },
    { key: 'paid', label: 'Payments Paid', value: paidInWindow, source: 'Payment.status=SUCCESS' },
    { key: 'delivered', label: 'Delivered', value: deliveredInWindow, source: 'Order.status=DELIVERED' },
  ]
  const first = stepDefs[0].value
  const funnel = stepDefs.map((step, i) => ({
    ...step,
    conversionFromPrevPct:
      i === 0 || stepDefs[i - 1].value === 0
        ? null
        : Math.round((step.value / stepDefs[i - 1].value) * 1000) / 10,
    conversionFromFirstPct: first === 0 ? null : Math.round((step.value / first) * 1000) / 10,
  }))

  const geo = geoRaw.map((g) => ({ city: g.city || 'Unknown', count: g._count }))
  const avgDelivery = (avgDeliveryRaw as any[])[0] || { avgMinutes: null, n: 0 }
  // DB size vs limit (audit item 57); limit null = unknown until
  // DB_SIZE_LIMIT_MB is set from the hosting plan quota.
  const { getDbSize } = await import('@/lib/db-size')
  const database = await getDbSize()

  return ok({
    counts: { users, patients, doctors, pharmacies, medicines, orders, approvedPharmacies, pendingPharmacies, openRequests, recentOrders },
    revenuePaise,
    revenue: revenuePaise, // paise (legacy field name)
    ordersByStatus,
    dailyRevenuePaise: dailyRevenue,
    dailyRevenue, // paise (legacy field name)
    topMedicines,
    funnel: { days, since: since.toISOString(), steps: funnel, eventCounts },
    geo,
    avgDeliveryMinutes: avgDelivery.avgMinutes == null ? null : Math.round(Number(avgDelivery.avgMinutes)),
    avgDeliverySample: Number(avgDelivery.n || 0),
    database,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
