import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole, notFound } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID } from 'crypto'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/appointments — patient's or doctor's appointments
export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
    if (!session) return badRequest('Authentication required')

    const where: any = {}
    if (session.role === ROLES.PATIENT && session.patientId) where.patientId = session.patientId
    if (session.role === ROLES.DOCTOR && session.doctorId) where.doctorId = session.doctorId

    const appointments = await db.appointment.findMany({
      where,
      include: {
        patient: { include: { user: true } },
        doctor: { include: { user: true } },
      },
      orderBy: { scheduledAt: 'desc' },
      take: 200,
    })
    return ok({ items: appointments, total: appointments.length })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// POST /api/v1/appointments — book an appointment
// Body: { doctorId, scheduledAt, type?, reason?, idempotencyKey? }
// If idempotencyKey matches an existing Appointment, that appointment is returned.
async function bookAppointmentHandler(req: NextRequest) {
  try {
    const session = await requireRole(req, ['PATIENT', 'ADMIN'])
    if (!session || !session.patientId) return badRequest('Patient authentication required')

    const body = await req.json().catch(() => ({} as any))
    const { doctorId } = body
    if (!doctorId) return badRequest('doctorId required')
    if (!body.scheduledAt) return badRequest('scheduledAt required')

    // ---------- IDEMPOTENCY ----------
    let idempotencyKey: string | undefined =
      (body.idempotencyKey || '').toString().trim() || undefined
    if (idempotencyKey) {
      const existing = await db.appointment.findUnique({
        where: { idempotencyKey },
        include: {
          patient: { include: { user: true } },
          doctor: { include: { user: true } },
        },
      })
      if (existing) return ok({ appointment: existing, idempotentReplay: true })
    } else {
      idempotencyKey = randomUUID()
    }

    const doctor = await db.doctor.findUnique({
      where: { id: doctorId },
      include: { user: true },
    })
    if (!doctor) return notFound('Doctor not found')
    if (doctor.verificationStatus !== 'APPROVED') return badRequest('Doctor not approved')

    const scheduledAt = new Date(body.scheduledAt)
    if (Number.isNaN(scheduledAt.getTime())) return badRequest('Invalid scheduledAt')
    if (scheduledAt.getTime() < Date.now() - 60 * 1000) return badRequest('Scheduled time must be in the future')

    const type = ['VIDEO', 'AUDIO', 'CHAT', 'IN_PERSON'].includes(body.type) ? body.type : 'VIDEO'

    // Optional: prevent double-booking (same doctor, same 30-min slot)
    const slotEnd = new Date(scheduledAt.getTime() + 30 * 60 * 1000)
    const slotStart = new Date(scheduledAt.getTime() - 30 * 60 * 1000)
    const conflicting = await db.appointment.findFirst({
      where: {
        doctorId,
        status: { in: ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS'] },
        scheduledAt: { gte: slotStart, lt: slotEnd },
      },
    })
    if (conflicting) return badRequest('This slot is already booked. Please pick another time.')

    const appointmentCode = `APT-${Math.floor(100000 + Math.random() * 899999)}`
    const appointment = await db.appointment.create({
      data: {
        appointmentCode,
        idempotencyKey,
        patientId: session.patientId,
        doctorId,
        scheduledAt,
        durationMin: 30,
        type,
        status: 'SCHEDULED',
        reason: body.reason || null,
        fee: doctor.consultationFee,
        paymentStatus: 'PENDING',
        meetingLink: type === 'VIDEO' ? `https://meet.jit.si/swasth-${appointmentCode}` : null,
      },
      include: {
        patient: { include: { user: true } },
        doctor: { include: { user: true } },
      },
    })

    // Notify doctor
    if (doctor.user) {
      await db.notification.create({
        data: {
          userId: doctor.user.id,
          type: 'APPOINTMENT_BOOKED',
          title: 'New Appointment',
          message: `${session.name} booked a ${type.toLowerCase()} consultation at ${scheduledAt.toLocaleString()}.`,
          data: JSON.stringify({ appointmentId: appointment.id, code: appointmentCode }),
        },
      })
      await relay({
        channel: channels.user(doctor.user.id),
        event: events.NOTIFICATION,
        payload: {
          type: 'APPOINTMENT_BOOKED',
          title: 'New Appointment',
          message: `${session.name} • ${scheduledAt.toLocaleString()}`,
          appointmentId: appointment.id,
        },
      })
    }

    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'APPOINTMENT_BOOKED',
        resourceType: 'Appointment',
        resourceId: appointment.id,
        metadata: JSON.stringify({ code: appointmentCode, doctorId, type, idempotencyKey }),
      },
    })

    return ok({ appointment, idempotencyKey })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withObservability({ name: 'appointments.create' }, bookAppointmentHandler)
