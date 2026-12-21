import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, forbidden, roleGate } from '@/lib/api'
import { computeNextDueAt } from '@/lib/refill'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, intSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const patchBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  snoozeDays: intSchema.nullable().optional(),
  quantity: intSchema.nullable().optional(),
  daysSupply: intSchema.nullable().optional(),
})

const patchParamsSchema = z.object({
  id: idSchema,
})

const deleteParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

async function ownedSchedule(req: NextRequest, id: string) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return { error: gate.response }
  const session = gate.session
  const patientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
  if (!patientId) return { error: forbidden('Patient profile not found') }
  const schedule = await db.refillSchedule.findUnique({ where: { id } })
  if (!schedule || schedule.patientId !== patientId) {
    return { error: notFound('Refill schedule not found') }
  }
  return { session, patientId, schedule }
}

// PATCH /api/v1/refills/[id] — pause/resume/cancel/snooze/adjust (owner only).
// Body: { status?: 'ACTIVE'|'PAUSED'|'CANCELLED'|'COMPLETED',
//         snoozeDays?: number, quantity?: number, daysSupply?: number }
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, patchParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const { error, schedule } = await ownedSchedule(req, id)
  if (error) return error

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const data: any = {}
  if (body.status != null) {
    if (!['ACTIVE', 'PAUSED', 'CANCELLED', 'COMPLETED'].includes(body.status)) {
      return badRequest('Invalid status')
    }
    data.status = body.status
    if (body.status === 'ACTIVE') data.snoozedUntil = null
  }
  if (body.snoozeDays != null) {
    const days = parseInt(body.snoozeDays, 10)
    if (Number.isNaN(days) || days < 1 || days > 90) return badRequest('snoozeDays must be 1-90')
    data.snoozedUntil = new Date(Date.now() + days * 86400_000)
  }
  if (body.quantity != null) {
    const quantity = parseInt(body.quantity, 10)
    if (Number.isNaN(quantity) || quantity < 1 || quantity > 999) return badRequest('Invalid quantity')
    data.quantity = quantity
  }
  if (body.daysSupply != null) {
    const daysSupply = parseInt(body.daysSupply, 10)
    if (Number.isNaN(daysSupply) || daysSupply < 3 || daysSupply > 365) {
      return badRequest('daysSupply must be between 3 and 365')
    }
    data.daysSupply = daysSupply
    if (schedule.lastDeliveredAt) {
      data.nextDueAt = computeNextDueAt(schedule.lastDeliveredAt, daysSupply)
    }
  }
  if (!Object.keys(data).length) return badRequest('Nothing to update')

  const updated = await db.refillSchedule.update({ where: { id }, data })
  return ok({ refill: updated })
}

// DELETE /api/v1/refills/[id] — cancel the schedule (soft; history kept).
async function DELETEHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, deleteParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const { error } = await ownedSchedule(req, id)
  if (error) return error
  const updated = await db.refillSchedule.update({ where: { id }, data: { status: 'CANCELLED' } })
  return ok({ refill: updated })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const PATCH = withApiErrorEnvelope(PATCHHandler)
export const DELETE = withApiErrorEnvelope(DELETEHandler)
