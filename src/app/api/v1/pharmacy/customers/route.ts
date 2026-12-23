import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { requireFeature } from '@/lib/plans'
import { resolveOwnPharmacyId } from '@/lib/pharmacy-scope'
import { z } from 'zod'
import { parseQuery, intStringSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const getQuerySchema = z.object({
  page: intStringSchema.optional(),
  limit: intStringSchema.optional(),
})

// GET /api/v1/pharmacy/customers — Pharmacy Pro CRM (audit D-21).
// Customers of the caller's own pharmacy only, derived from delivered/
// active orders. Phone is masked to last 4: CRM needs recognition,
// not a harvestable contact list.
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session

  const feature = await requireFeature(session.userId, 'pharmacy.crm', { role: session.role })
  if (!feature.ok) return NextResponse.json(feature.body, { status: feature.status })

  const pharmacyId = await resolveOwnPharmacyId(session)
  if (!pharmacyId) return forbidden('Pharmacy profile not found')

  const orders = await db.order.findMany({
    where: { pharmacyId, status: { notIn: ['CANCELLED', 'REJECTED', 'EXPIRED'] } },
    select: {
      patientId: true,
      medicineTotal: true,
      status: true,
      createdAt: true,
      patient: { select: { user: { select: { name: true, phone: true } } } },
    },
    orderBy: { createdAt: 'desc' },
    take: 5000,
  })

  const byPatient = new Map<
    string,
    {
      patientId: string
      name: string
      phoneMasked: string | null
      orderCount: number
      deliveredCount: number
      lifetimeMedicinePaise: bigint
      lastOrderAt: Date
    }
  >()
  for (const o of orders) {
    const existing = byPatient.get(o.patientId)
    const phone = o.patient?.user?.phone ?? null
    if (!existing) {
      byPatient.set(o.patientId, {
        patientId: o.patientId,
        name: o.patient?.user?.name ?? 'Patient',
        phoneMasked: phone ? `******${phone.slice(-4)}` : null,
        orderCount: 1,
        deliveredCount: o.status === 'DELIVERED' ? 1 : 0,
        lifetimeMedicinePaise: o.status === 'DELIVERED' ? BigInt(o.medicineTotal) : 0n,
        lastOrderAt: o.createdAt,
      })
    } else {
      existing.orderCount += 1
      if (o.status === 'DELIVERED') {
        existing.deliveredCount += 1
        existing.lifetimeMedicinePaise += BigInt(o.medicineTotal)
      }
    }
  }

  const all = [...byPatient.values()].sort(
    (a, b) => b.lastOrderAt.getTime() - a.lastOrderAt.getTime(),
  )
  const page = Math.max(1, parsed.data.page ?? 1)
  const limit = Math.min(200, Math.max(1, parsed.data.limit ?? 50))
  const items = all.slice((page - 1) * limit, page * limit).map((c) => ({
    ...c,
    lifetimeMedicinePaise: Number(c.lifetimeMedicinePaise),
  }))
  return ok({ items, total: all.length, page, limit })
}

export const GET = withApiErrorEnvelope(GETHandler)
