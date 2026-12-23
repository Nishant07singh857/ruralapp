import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, forbidden, notFound, roleGate } from '@/lib/api'
import { isPublishedSlotStart } from '@/lib/doctor-slots'
import { safeUserSelect } from '@/lib/safe-user'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID, randomInt } from 'crypto'
import { ROLES } from '@/lib/constants';
import { licenceBlockReason, doctorPublicSelect } from '@/lib/licence'
import { z } from 'zod'
import { parseBody, idSchema, longTextSchema, scalarSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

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
async function GETHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, ['PATIENT', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
    if (!gate.session) return gate.response
    const session = gate.session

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
    log.error({ msg: 'appointments error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// POST /api/v1/appointments — book an appointment
// Body: { doctorId, scheduledAt, type?, reason?, idempotencyKey? }
// If idempotencyKey matches an existing Appointment, that appointment is returned.
async function bookAppointmentHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
    if (!gate.session) return gate.response
    const session = gate.session
    if (!session.patientId) return forbidden('Patient authentication required')
    const patientId: string = session.patientId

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
      if (existing && existing.patientId !== patientId) return forbidden('Idempotency key belongs to another patient')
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

    // Honest availability (P2): only a slot start the doctor actually
    // published (DoctorClinicSchedule, IST) is bookable. No published
    // schedule = no online booking; the clinic confirms timing offline.
    // This stops direct API calls booking invented times the slots
    // endpoint no longer serves.
    const clinicLinks = await db.doctorClinic.findMany({
      where: { doctorId, isActive: true, leftAt: null },
      select: {
        schedules: {
          where: { isActive: true },
          select: { dayOfWeek: true, startTime: true, endTime: true, slotDurationMin: true },
        },
      },
    })
    const published = clinicLinks.flatMap((c) => c.schedules)
    const withinHorizon = scheduledAt.getTime() <= Date.now() + 30 * 24 * 60 * 60 * 1000
    if (!withinHorizon || !isPublishedSlotStart(published, scheduledAt)) {
      return fail(
        {
          code: published.length === 0 ? 'DOCTOR_AVAILABILITY_NOT_PUBLISHED' : 'SLOT_NOT_PUBLISHED',
          message:
            published.length === 0
              ? 'This clinic has not published online timings yet. Please check with the clinic — they will confirm the appointment time.'
              : 'That time is not an available slot for this doctor. Please pick a published slot.',
        },
        409,
      )
    }

    const type = ['VIDEO', 'AUDIO', 'CHAT', 'IN_PERSON'].includes(body.type) ? body.type : 'VIDEO'

    // Atomic slot claim (item 17): conflict check + create run in ONE
    // transaction serialised per doctor by a Postgres advisory lock, so
    // two concurrent bookings for overlapping slots cannot both pass
    // the check. A partial unique index on (doctorId, scheduledAt) for
    // active statuses is defence-in-depth (migration
    // 20261216130000_high_appointment_slot); the lock also covers
    // overlapping-but-not-identical start times the index cannot.
    const slotEnd = new Date(scheduledAt.getTime() + 30 * 60 * 1000)
    const slotStart = new Date(scheduledAt.getTime() - 30 * 60 * 1000)
    const appointmentCode = `APT-${randomInt(100000, 1000000)}`
    type Claim =
      | { kind: 'booked'; appointment: any }
      | { kind: 'conflict' }
      | { kind: 'replay'; appointment: any }
    let claim: Claim
    try {
      claim = await db.$transaction(async (tx): Promise<Claim> => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`appointment-slot:${doctorId}`}))`
        // Idempotency re-check inside the lock (concurrent retry).
        const replay = await tx.appointment.findUnique({
          where: { idempotencyKey },
          include: {
            patient: { include: { user: { select: safeUserSelect } } },
            doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
          },
        })
        if (replay) {
          if (replay.patientId !== patientId) throw new Error('IDEMPOTENCY_OTHER_PATIENT')
          return { kind: 'replay', appointment: replay }
        }
        const conflicting = await tx.appointment.findFirst({
          where: {
            doctorId,
            status: { in: ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS'] },
            scheduledAt: { gte: slotStart, lt: slotEnd },
          },
          select: { id: true },
        })
        if (conflicting) return { kind: 'conflict' }
        const appointment = await tx.appointment.create({
          data: {
            appointmentCode,
            idempotencyKey,
            patientId,
            doctorId,
            scheduledAt,
            durationMin: 30,
            type,
            status: 'SCHEDULED',
            reason: body.reason || null,
            fee: doctor.consultationFee, // paise
            paymentStatus: 'PENDING',
            // No public/guessable meeting link: video join is minted
            // per-participant by /appointments/[id]/consult.
            meetingLink: null,
          },
          include: {
            patient: { include: { user: { select: safeUserSelect } } },
            doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
          },
        })
        return { kind: 'booked', appointment }
      })
    } catch (err: any) {
      if (err?.message === 'IDEMPOTENCY_OTHER_PATIENT') {
        return forbidden('Idempotency key belongs to another patient')
      }
      // Unique violation (partial slot index / idempotency / code):
      // the slot was claimed concurrently — fail closed with 409-style
      // guidance instead of a 500 or a double booking.
      if (err?.code === 'P2002') {
        const replay = await db.appointment.findUnique({
          where: { idempotencyKey },
          include: {
            patient: { include: { user: { select: safeUserSelect } } },
            doctor: { select: { ...doctorPublicSelect, user: { select: safeUserSelect } } },
          },
        }).catch(() => null)
        if (replay && replay.patientId === patientId) {
          return ok({ appointment: replay, idempotentReplay: true })
        }
        return badRequest('This slot is already booked. Please pick another time.')
      }
      throw err
    }
    if (claim.kind === 'conflict') {
      return badRequest('This slot is already booked. Please pick another time.')
    }
    if (claim.kind === 'replay') {
      return ok({ appointment: claim.appointment, idempotentReplay: true })
    }
    const appointment = claim.appointment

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
    log.error({ msg: 'appointments error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withObservability({ name: 'appointments.create' }, bookAppointmentHandler)

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
