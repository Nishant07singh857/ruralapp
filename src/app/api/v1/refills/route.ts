import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, roleGate } from '@/lib/api'
import {
  computeNextDueAt,
  isRefillReminderDue,
  reminderWindowStart,
  syncRefillSchedules,
  DEFAULT_DAYS_SUPPLY,
} from '@/lib/refill'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema, intSchema, scalarSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  sync: z.string().max(500).optional(),
})

const postBodySchema = z.object({
  medicineName: scalarSchema.nullable().optional(),
  quantity: intSchema.nullable().optional(),
  daysSupply: intSchema.nullable().optional(),
  lastDeliveredAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
  medicineId: z.union([z.literal(''), idSchema]).nullable().optional(),
  pharmacyId: z.union([z.literal(''), idSchema]).nullable().optional(),
  prescriptionId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

async function patientIdFor(session: any): Promise<string | null> {
  return session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    || null
}

function shape(schedule: any) {
  return {
    ...schedule,
    reminderDue: isRefillReminderDue(schedule),
    reminderWindowStart: reminderWindowStart(schedule.nextDueAt),
  }
}

// GET /api/v1/refills — patient's refill schedules (soonest due first).
// Re-derives from delivered orders first (cheap upsert; ?sync=0 to skip).
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const patientId = await patientIdFor(session)
  if (!patientId) return forbidden('Patient profile not found')

  if (req.nextUrl.searchParams.get('sync') !== '0') {
    await syncRefillSchedules(db, patientId)
  }
  const schedules = await db.refillSchedule.findMany({
    where: { patientId, status: { in: ['ACTIVE', 'PAUSED'] } },
    include: { pharmacy: { select: { id: true, name: true, city: true } } },
    orderBy: { nextDueAt: 'asc' },
  })
  const items = schedules.map(shape)
  return ok({ items, total: items.length })
}

// POST /api/v1/refills — manually add a refill schedule.
// Body: { medicineName, medicineId?, quantity?, daysSupply?,
//         lastDeliveredAt? (ISO; default now), pharmacyId?, prescriptionId? }
async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const patientId = await patientIdFor(session)
  if (!patientId) return forbidden('Patient profile not found')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const medicineName = (body.medicineName || '').toString().trim()
  if (!medicineName) return badRequest('medicineName required')
  const quantity = parseInt(body.quantity ?? '1', 10)
  if (Number.isNaN(quantity) || quantity < 1 || quantity > 999) return badRequest('Invalid quantity')
  const daysSupply = parseInt(body.daysSupply ?? String(DEFAULT_DAYS_SUPPLY), 10)
  if (Number.isNaN(daysSupply) || daysSupply < 3 || daysSupply > 365) {
    return badRequest('daysSupply must be between 3 and 365')
  }
  const lastDeliveredAt = body.lastDeliveredAt ? new Date(body.lastDeliveredAt) : new Date()
  if (Number.isNaN(lastDeliveredAt.getTime())) return badRequest('Invalid lastDeliveredAt')

  const schedule = await db.refillSchedule.upsert({
    where: { patientId_medicineName: { patientId, medicineName } },
    create: {
      patientId,
      medicineName,
      medicineId: body.medicineId || null,
      quantity,
      pharmacyId: body.pharmacyId || null,
      prescriptionId: body.prescriptionId || null,
      daysSupply,
      lastDeliveredAt,
      nextDueAt: computeNextDueAt(lastDeliveredAt, daysSupply),
      status: 'ACTIVE',
    },
    update: {
      medicineId: body.medicineId || null,
      quantity,
      pharmacyId: body.pharmacyId || null,
      prescriptionId: body.prescriptionId || null,
      daysSupply,
      lastDeliveredAt,
      nextDueAt: computeNextDueAt(lastDeliveredAt, daysSupply),
      status: 'ACTIVE',
      snoozedUntil: null,
    },
  })
  return ok({ refill: shape(schedule) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
