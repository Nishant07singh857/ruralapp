import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/doctors/[id]/slots — available slots for next 7 days (mock 9:00–6:00 PM, 30-min)
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const doctor = await db.doctor.findUnique({ where: { id } })
  if (!doctor) return notFound('Doctor not found')

  // Build 7-day slot grid starting tomorrow.
  // Mock slots: 9:00, 9:30, 10:00, ... up to 17:30 (last one)
  const baseSlots = [
    '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
    '12:00', '12:30',
    '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
    '17:00', '17:30',
  ]

  // Find existing booked slots for this doctor to filter them out
  const startDate = new Date()
  startDate.setHours(0, 0, 0, 0)
  const endDate = new Date(startDate)
  endDate.setDate(endDate.getDate() + 8)

  const existing = await db.appointment.findMany({
    where: {
      doctorId: id,
      status: { in: ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS'] },
      scheduledAt: { gte: startDate, lt: endDate },
    },
    select: { scheduledAt: true },
  })
  const bookedKeys = new Set(
    existing.map((a) => {
      const d = new Date(a.scheduledAt)
      return `${d.toISOString().split('T')[0]} ${d.getHours().toString().padStart(2, '0')}:${d
        .getMinutes()
        .toString()
        .padStart(2, '0')}`
    })
  )

  const days: { date: string; dayLabel: string; slots: { time: string; available: boolean; iso: string }[] }[] = []
  for (let i = 1; i <= 7; i++) {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() + i)
    const dateStr = d.toISOString().split('T')[0] // YYYY-MM-DD
    const dayLabel = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

    const slots = baseSlots.map((time) => {
      const [hh, mm] = time.split(':').map((x) => parseInt(x, 10))
      const slotDate = new Date(d)
      slotDate.setHours(hh, mm, 0, 0)
      const key = `${dateStr} ${time}`
      return {
        time,
        available: !bookedKeys.has(key) && slotDate.getTime() > Date.now(),
        iso: slotDate.toISOString(),
      }
    })

    days.push({ date: dateStr, dayLabel, slots })
  }

  return ok({ doctorId: id, days })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
