import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { requireFeature } from '@/lib/plans'
import { resolveOwnPharmacyId } from '@/lib/pharmacy-scope'
import { z } from 'zod'
import { parseQuery, queryIntSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const getQuerySchema = z.object({ days: queryIntSchema(1, 365).optional() })

// GET /api/v1/pharmacy/analytics?days=30 — Pharmacy Pro feature
// (audit D-21: sold in the plan, previously ungated/client-computed).
// Aggregates only the caller's own pharmacy orders.
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session

  const feature = await requireFeature(session.userId, 'pharmacy.analytics', {
    role: session.role,
  })
  if (!feature.ok) return NextResponse.json(feature.body, { status: feature.status })

  const pharmacyId = await resolveOwnPharmacyId(session)
  if (!pharmacyId) return forbidden('Pharmacy profile not found')

  const days = parsed.data.days ?? 30
  const since = new Date(Date.now() - days * 86400_000)
  const orders = await db.order.findMany({
    where: { pharmacyId, createdAt: { gte: since } },
    select: {
      status: true,
      medicineTotal: true,
      totalAmount: true,
      patientId: true,
      createdAt: true,
    },
    take: 5000,
  })
  const delivered = orders.filter((o) => o.status === 'DELIVERED')
  const byStatus: Record<string, number> = {}
  for (const o of orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1
  const revenuePaise = delivered.reduce((s, o) => s + BigInt(o.medicineTotal), 0n)
  return ok({
    pharmacyId,
    days,
    orderCount: orders.length,
    deliveredCount: delivered.length,
    cancelledCount: byStatus.CANCELLED ?? 0,
    uniquePatients: new Set(orders.map((o) => o.patientId)).size,
    deliveredMedicineRevenuePaise: Number(revenuePaise),
    averageDeliveredOrderPaise:
      delivered.length > 0 ? Number(revenuePaise / BigInt(delivered.length)) : 0,
    ordersByStatus: byStatus,
  })
}

export const GET = withApiErrorEnvelope(GETHandler)
