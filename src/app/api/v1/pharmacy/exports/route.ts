import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { forbidden, roleGate } from '@/lib/api'
import { requireFeature } from '@/lib/plans'
import { resolveOwnPharmacyId } from '@/lib/pharmacy-scope'
import { z } from 'zod'
import { parseQuery, queryIntSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const getQuerySchema = z.object({ days: queryIntSchema(1, 365).optional() })

function csvCell(value: string | number): string {
  const s = String(value)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// GET /api/v1/pharmacy/exports?days=30 — Pharmacy Pro reports/exports
// (audit D-21). Server-generated CSV of the caller's own orders; no
// patient name/phone/address columns — order economics only, so an
// exported file is not a PHI leak waiting to happen.
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session

  const feature = await requireFeature(session.userId, 'pharmacy.exports', {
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
      orderCode: true,
      status: true,
      fulfilmentType: true,
      medicineTotal: true,
      deliveryFee: true,
      platformFee: true,
      taxAmount: true,
      discountAmount: true,
      totalAmount: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
    take: 5000,
  })

  const header =
    'orderCode,createdAt,status,fulfilmentType,medicineTotalPaise,deliveryFeePaise,platformFeePaise,taxPaise,discountPaise,totalPaise'
  const rows = orders.map((o) =>
    [
      o.orderCode,
      o.createdAt.toISOString(),
      o.status,
      o.fulfilmentType,
      Number(o.medicineTotal),
      Number(o.deliveryFee),
      Number(o.platformFee),
      Number(o.taxAmount),
      Number(o.discountAmount),
      Number(o.totalAmount),
    ]
      .map(csvCell)
      .join(','),
  )
  return new NextResponse([header, ...rows].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="swasth-pharmacy-orders.csv"',
      'Cache-Control': 'private, no-store',
    },
  })
}

export const GET = withApiErrorEnvelope(GETHandler)
