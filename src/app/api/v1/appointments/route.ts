import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, forbidden, requireRole, notFound } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID, randomInt } from 'crypto'
import { ROLES } from '@/lib/constants';
import { licenceBlockReason, doctorPublicSelect } from '@/lib/licence'
import { z } from 'zod'
import { parseBody, idSchema, longTextSchema, scalarSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const bookAppointmentHandlerBodySchema = z.object({
  scheduledAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
  idempotencyKey: scalarSchema.nullable().optional(),
  type: z.string().trim().max(100).nullable().optional(),
  reason: longTextSchema.nullable().optional(),
  doctorId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/appointments — patient's or doctor's appointments
export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
    if (!session) return unauthorized('Authentication required')

    // Fail closed: missing profile id => 403, never the full table.
    const where: any = {}
    if (session.role === ROLES.PATIENT) {
      const patientId = session.patientId
        || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
      if (!patientId) return forbidden('Patient profile not found')
      where.patientId = patientId
    } else if (session.role === ROLES.DOCTOR) {
      const doctorId = session.doctorId
        || (await db.doctor.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
      if (!doctorId) return forbidden('Doctor profile not found')
      where.doctorId = doctorId
    }
    // ADMIN / SUPER_ADMIN: unscoped

    const appointments = await db.appointment.findMany({
      where,
      include: {
        patient: { include: { user: { select: safeUserSelect } } },
        doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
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

    const parsedBody = await parseBody(req, bookAppointmentHandlerBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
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
          patient: { include: { user: { select: safeUserSelect } } },
          doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
        },
      })
      if (existing && existing.patientId !== session.patientId) return forbidden('Idempotency key belongs to another patient')
      if (existing) return ok({ appointment: existing, idempotentReplay: true })
    } else {
      idempotencyKey = randomUUID()
    }

    const doctor = await db.doctor.findUnique({
      where: { id: doctorId },
      include: { user: { select: safeUserSelect } },
    })
    if (!doctor) return notFound('Doctor not found')
    // Unverified or licence-expired doctors receive no appointments.
    const doctorBlock = licenceBlockReason(doctor, 'Doctor')
    if (doctorBlock) return badRequest(doctorBlock)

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

    const appointmentCode = `APT-${randomInt(100000, 1000000)}`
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
        fee: doctor.consultationFee, // paise
        paymentStatus: 'PENDING',
        // No public/guessable meeting link: video join is minted per-participant
        // by /appointments/[id]/consult (env-gated Daily/Jitsi, fail-closed).
        meetingLink: null,
      },
      include: {
        patient: { include: { user: { select: safeUserSelect } } },
        doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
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
