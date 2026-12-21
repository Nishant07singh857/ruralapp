import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { ROLES } from '@/lib/constants';
import { doctorPublicSelect } from '@/lib/licence'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const patchBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  notes: longTextSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const patchParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// State machine: SCHEDULED → CONFIRMED → IN_PROGRESS → COMPLETED
const ALLOWED: Record<string, string[]> = {
  SCHEDULED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
}

const STATUS_TITLES: Record<string, string> = {
  SCHEDULED: 'Appointment Scheduled',
  CONFIRMED: 'Appointment Confirmed',
  IN_PROGRESS: 'Consultation Started',
  COMPLETED: 'Consultation Completed',
  CANCELLED: 'Appointment Cancelled',
  NO_SHOW: 'Patient Did Not Show',
}

// GET /api/v1/appointments/[id]
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const appointment = await db.appointment.findUnique({
    where: { id },
    include: {
      patient: { include: { user: { select: safeUserSelect } } },
      doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
    },
  })
  if (!appointment) return notFound('Appointment not found')

  if (session.role === ROLES.PATIENT && session.patientId !== appointment.patientId) {
    return badRequest('Not your appointment')
  }
  if (session.role === ROLES.DOCTOR && session.doctorId !== appointment.doctorId) {
    return badRequest('Not your appointment')
  }

  return ok({ appointment })
}

// PATCH /api/v1/appointments/[id] — update status (doctor or admin)
// Body: { status, notes? }
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, patchParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['DOCTOR', 'ADMIN', 'PATIENT'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const nextStatus = body.status
  if (!nextStatus) return badRequest('status required')

  const appointment = await db.appointment.findUnique({
    where: { id },
    include: { patient: { include: { user: { select: safeUserSelect } } }, doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } } },
  })
  if (!appointment) return notFound('Appointment not found')

  // Authorization
  if (session.role === ROLES.DOCTOR) {
    if (appointment.doctorId !== session.doctorId) return badRequest('Not your appointment')
  } else if (session.role === ROLES.PATIENT) {
    if (appointment.patientId !== session.patientId) return badRequest('Not your appointment')
    if (nextStatus !== 'CANCELLED') return badRequest('Patients can only cancel')
  }

  const allowed = ALLOWED[appointment.status] || []
  if (!allowed.includes(nextStatus)) {
    return badRequest(`Cannot transition from ${appointment.status} to ${nextStatus}`)
  }

  const updateData: any = { status: nextStatus, notes: body.notes || appointment.notes }
  if (nextStatus === 'CANCELLED') {
    updateData.cancelledBy = session.userId
    updateData.cancelledAt = new Date()
    // No captured payment to refund: PENDING stays PENDING; a PAID
    // appointment is flagged for the refund flow, never auto-REFUNDED.
    if (appointment.paymentStatus === 'PAID') updateData.paymentStatus = 'REFUND_PENDING'
  }

  const updated = await db.appointment.update({
    where: { id },
    data: updateData,
    include: {
      patient: { include: { user: { select: safeUserSelect } } },
      doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
    },
  })

  // Notify patient + doctor
  const notifyUserIds = [
    appointment.patient?.userId,
    appointment.doctor?.userId,
  ].filter(Boolean) as string[]

  for (const userId of notifyUserIds) {
    if (userId === session.userId) continue // skip the actor
    await db.notification.create({
      data: {
        userId,
        type: `APPOINTMENT_${nextStatus}`,
        title: STATUS_TITLES[nextStatus] || `Appointment ${nextStatus}`,
        message: `Appointment ${appointment.appointmentCode} is now ${nextStatus.replace(/_/g, ' ').toLowerCase()}.`,
        data: JSON.stringify({ appointmentId: id, status: nextStatus }),
      },
    })
    await relay({
      channel: channels.user(userId),
      event: events.NOTIFICATION,
      payload: {
        type: `APPOINTMENT_${nextStatus}`,
        title: STATUS_TITLES[nextStatus] || `Appointment ${nextStatus}`,
        message: `${appointment.appointmentCode} → ${nextStatus}`,
        appointmentId: id,
      },
    })
  }
  await relay({
    channel: channels.order(id),
    event: events.ORDER_STATUS,
    payload: { appointmentId: id, status: nextStatus },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `APPOINTMENT_${nextStatus}`,
      resourceType: 'Appointment',
      resourceId: id,
      metadata: JSON.stringify({ code: appointment.appointmentCode, from: appointment.status, to: nextStatus }),
    },
  })

  return ok({ appointment: updated })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
