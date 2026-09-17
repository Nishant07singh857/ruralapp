import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/stats — platform-wide KPIs
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const [
    users, patients, doctors, pharmacies, medicines, orders,
    approvedPharmacies, pendingPharmacies, openRequests, payments,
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
    db.payment.findMany({ where: { status: 'SUCCESS' } }),
  ])

  const revenue = payments.reduce((s, p) => s + p.amount, 0)

  const ordersByStatusRaw = await db.order.groupBy({ by: ['status'], _count: true })
  const ordersByStatus = Object.fromEntries(ordersByStatusRaw.map((r) => [r.status, r._count]))

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const recentOrders = await db.order.count({ where: { createdAt: { gte: sevenDaysAgo } } })

  const recentPayments = await db.payment.findMany({
    where: { status: 'SUCCESS', createdAt: { gte: sevenDaysAgo } },
    select: { amount: true, createdAt: true },
  })
  const dailyRevenue: Record<string, number> = {}
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
    dailyRevenue[d.toISOString().slice(0, 10)] = 0
  }
  for (const p of recentPayments) {
    const key = p.createdAt.toISOString().slice(0, 10)
    if (key in dailyRevenue) dailyRevenue[key] += p.amount
  }

  const orderItems = await db.orderItem.findMany({ select: { medicineName: true, quantity: true, price: true } })
  const medAgg: Record<string, { qty: number; revenue: number }> = {}
  for (const it of orderItems) {
    if (!medAgg[it.medicineName]) medAgg[it.medicineName] = { qty: 0, revenue: 0 }
    medAgg[it.medicineName].qty += it.quantity
    medAgg[it.medicineName].revenue += it.price * it.quantity
  }
  const topMedicines = Object.entries(medAgg)
    .map(([name, v]) => ({ name, ...v }))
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
