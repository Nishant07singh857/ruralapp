import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { requireFeature } from '@/lib/plans'
import { z } from 'zod'
import { parseQuery, queryIntSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const getQuerySchema = z.object({ days: queryIntSchema(1, 365).optional() })

// GET /api/v1/doctor/analytics?days=30 — Doctor Pro analytics
// (audit D-21). Own appointments only; fee totals count PAID rows
// separately from booked value so unpaid fees are never shown as income.
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['DOCTOR'])
  if (!gate.session) return gate.response
  const session = gate.session

  const feature = await requireFeature(session.userId, 'doctor.analytics', {
    role: session.role,
  })
  if (!feature.ok) return NextResponse.json(feature.body, { status: feature.status })

  const doctor = await db.doctor.findUnique({
    where: { userId: session.userId },
    select: { id: true },
  })
  if (!doctor) return forbidden('Doctor profile not found')

  const days = parsed.data.days ?? 30
  const since = new Date(Date.now() - days * 86400_000)
  const appointments = await db.appointment.findMany({
    where: { doctorId: doctor.id, scheduledAt: { gte: since } },
    select: { status: true, type: true, fee: true, paymentStatus: true, patientId: true },
    take: 5000,
  })
  const completed = appointments.filter((a) => a.status === 'COMPLETED')
  const paidCompleted = completed.filter((a) => a.paymentStatus === 'PAID')
  const byStatus: Record<string, number> = {}
  const byType: Record<string, number> = {}
  for (const a of appointments) {
    byStatus[a.status] = (byStatus[a.status] ?? 0) + 1
    byType[a.type] = (byType[a.type] ?? 0) + 1
  }
  return ok({
    doctorId: doctor.id,
    days,
    appointmentCount: appointments.length,
    completedCount: completed.length,
    uniquePatients: new Set(appointments.map((a) => a.patientId)).size,
    bookedFeePaise: Number(completed.reduce((s, a) => s + BigInt(a.fee), 0n)),
    collectedFeePaise: Number(paidCompleted.reduce((s, a) => s + BigInt(a.fee), 0n)),
    appointmentsByStatus: byStatus,
    appointmentsByType: byType,
  })
}

export const GET = withApiErrorEnvelope(GETHandler)
