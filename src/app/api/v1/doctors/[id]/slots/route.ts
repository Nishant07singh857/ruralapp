import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { buildDoctorSlotDays, validSchedules } from '@/lib/doctor-slots'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

export const runtime = 'nodejs'

// GET /api/v1/doctors/[id]/slots — REAL availability only (P2 honesty):
// slots are derived from the doctor's published DoctorClinicSchedule
// rows (active clinic link + active schedule, IST wall clock). A doctor
// with no published schedule returns days: [] with
// availability: 'NOT_PUBLISHED' — the old invented 9:00–17:30 grid is
// gone; the UI tells the patient the clinic confirms timing instead of
// letting them "book" a time nobody offered.
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const doctor = await db.doctor.findUnique({
    where: { id },
    select: {
      id: true,
      doctorClinics: {
        where: { isActive: true, leftAt: null },
        select: {
          schedules: {
            where: { isActive: true },
            select: { dayOfWeek: true, startTime: true, endTime: true, slotDurationMin: true },
          },
        },
      },
    },
  })
  if (!doctor) return notFound('Doctor not found')

  const schedules = validSchedules(doctor.doctorClinics.flatMap((c) => c.schedules))
  if (schedules.length === 0) {
    return ok({ doctorId: id, availability: 'NOT_PUBLISHED', days: [] })
  }

  const now = new Date()
  const horizon = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000)
  const existing = await db.appointment.findMany({
    where: {
      doctorId: id,
      status: { in: ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS'] },
      scheduledAt: { gte: now, lt: horizon },
    },
    select: { scheduledAt: true, durationMin: true },
  })

  const days = buildDoctorSlotDays(schedules, existing, now, 7)
  return ok({ doctorId: id, availability: 'PUBLISHED', days })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
