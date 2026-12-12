import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/stats â€” platform-wide KPIs
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

  const [
    users, patients, doctors, pharmacies, medicines, orders,
    approvedPharmacies, pendingPharmacies, openRequests, paymentsAgg,
    ordersByStatusRaw, recentOrders, recentPayments, orderItemsAgg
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
    db.orderItem.groupBy({ by: ['medicineName'], _sum: { quantity: true, price: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 15 }),
  ])

  const revenue = Number(paymentsAgg._sum.amount || 0)

  const ordersByStatus = Object.fromEntries(ordersByStatusRaw.map((r) => [r.status, r._count]))

  const dailyRevenue: Record<string, number> = {}
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
    dailyRevenue[d.toISOString().slice(0, 10)] = 0
  }
  for (const p of recentPayments) {
    const key = p.createdAt.toISOString().slice(0, 10)
    if (key in dailyRevenue) dailyRevenue[key] += Number(p.amount)
  }

  const topMedicines = orderItemsAgg
    .map(it => ({
      name: it.medicineName,
      qty: it._sum.quantity || 0,
      revenue: (it._sum.quantity || 0) * Number(it._sum.price || 0)
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8)

  return ok({
    counts: { users, patients, doctors, pharmacies, medicines, orders, approvedPharmacies, pendingPharmacies, openRequests, recentOrders },
    revenue,
    ordersByStatus,
    dailyRevenue,
    topMedicines,
  })
}

