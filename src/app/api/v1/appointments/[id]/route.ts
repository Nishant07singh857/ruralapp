import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { ROLES } from '@/lib/constants';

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
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const appointment = await db.appointment.findUnique({
    where: { id },
    include: {
      patient: { include: { user: true } },
      doctor: { include: { user: true } },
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
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['DOCTOR', 'ADMIN', 'PATIENT'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const nextStatus = body.status
  if (!nextStatus) return badRequest('status required')

  const appointment = await db.appointment.findUnique({
    where: { id },
    include: { patient: { include: { user: true } }, doctor: { include: { user: true } } },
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
    if (appointment.paymentStatus === 'PENDING') updateData.paymentStatus = 'REFUNDED'
  }

  const updated = await db.appointment.update({
    where: { id },
    data: updateData,
    include: {
      patient: { include: { user: true } },
      doctor: { include: { user: true } },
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
