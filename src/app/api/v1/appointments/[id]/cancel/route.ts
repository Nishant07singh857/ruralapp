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

const postBodySchema = z.object({
  reason: longTextSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/appointments/[id]/cancel — cancel an appointment
// Body: { reason? }
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any

  const appointment = await db.appointment.findUnique({
    where: { id },
    include: { patient: { include: { user: { select: safeUserSelect } } }, doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } } },
  })
  if (!appointment) return notFound('Appointment not found')

  // Authorization
  if (session.role === ROLES.PATIENT && appointment.patientId !== session.patientId) {
    return badRequest('Not your appointment')
  }
  if (session.role === ROLES.DOCTOR && appointment.doctorId !== session.doctorId) {
    return badRequest('Not your appointment')
  }

  if (appointment.status === 'COMPLETED' || appointment.status === 'CANCELLED') {
    return badRequest(`Appointment already ${appointment.status.toLowerCase()}`)
  }

  const updated = await db.appointment.update({
    where: { id },
    data: {
      status: 'CANCELLED',
      cancelledBy: session.userId,
      cancelledAt: new Date(),
      notes: body.reason ? `[Cancel reason] ${body.reason}` : appointment.notes,
      paymentStatus: appointment.paymentStatus === 'PAID' ? 'REFUND_PENDING' : appointment.paymentStatus,
    },
    include: {
      patient: { include: { user: { select: safeUserSelect } } },
      doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
    },
  })

  // Notify counterparty
  const counterpartyUserId =
    session.role === ROLES.PATIENT
      ? appointment.doctor?.userId
      : appointment.patient?.userId

  if (counterpartyUserId) {
    await db.notification.create({
      data: {
        userId: counterpartyUserId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancelled',
        message: `Appointment ${appointment.appointmentCode} has been cancelled by ${session.name}.`,
        data: JSON.stringify({ appointmentId: id, reason: body.reason || null }),
      },
    })
    await relay({
      channel: channels.user(counterpartyUserId),
      event: events.NOTIFICATION,
      payload: {
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancelled',
        message: `${appointment.appointmentCode} cancelled`,
        appointmentId: id,
      },
    })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'APPOINTMENT_CANCELLED',
      resourceType: 'Appointment',
      resourceId: id,
      metadata: JSON.stringify({ code: appointment.appointmentCode, reason: body.reason || null }),
    },
  })

  return ok({ appointment: updated })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
