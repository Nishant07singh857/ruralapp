import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, forbidden, getSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody, pincodeSchema, shortTextSchema } from '@/lib/validation'
import { requireFeature } from '@/lib/plans'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  address: z.string().max(10000).nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// Doctor identity comes ONLY from the verified JWT (session.doctorId, or the
// Doctor row owned by session.userId). x-doctor-id / x-user-id headers are
// ignored entirely — they were spoofable by any caller.
async function resolveDoctor(req: NextRequest): Promise<{ session?: any; doctor?: any; error?: NextResponse }> {
  const session = await getSession(req)
  if (!session) return { error: unauthorized('Authentication required') }
  if (session.role !== 'DOCTOR') return { error: forbidden('Doctor access required') }
  const doctor = session.doctorId
    ? await db.doctor.findFirst({ where: { id: session.doctorId, userId: session.userId }, include: { user: { select: { name: true } } } })
    : await db.doctor.findUnique({ where: { userId: session.userId }, include: { user: { select: { name: true } } } })
  if (!doctor) return { error: forbidden('Doctor profile not found') }
  return { session, doctor }
}

// GET all labs owned by the authenticated doctor
async function GETHandler(req: NextRequest) {
  try {
    const { doctor, error } = await resolveDoctor(req)
    if (error) return error

    const labs = await db.lab.findMany({ where: { ownerDoctorId: doctor!.id } })
    return ok({ items: labs })
  } catch (error) {
    log.error({ msg: 'doctor/labs error', err: error })
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}

// POST create a new lab for the authenticated doctor (DOCTOR_PRO feature;
// listing existing labs stays free so a lapsed plan never hides data).
async function POSTHandler(req: NextRequest) {
  try {
    const { session, doctor, error } = await resolveDoctor(req)
    if (error) return error

    const gate = await requireFeature(session.userId, 'doctor.owned_labs', { role: session.role })
    if (!gate.ok) return NextResponse.json(gate.body, { status: gate.status })

    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const { name, address, pincode } = body
    if (!name) return badRequest('Lab name is required')

    const lab = await db.lab.create({
      data: {
        ownerDoctorId: doctor!.id,
        name,
        ownerName: doctor!.user?.name || '',
        address: address || '',
        pincode: pincode || '',
      },
    })

    return ok({ lab })
  } catch (error) {
    log.error({ msg: 'doctor/labs error', err: error })
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
