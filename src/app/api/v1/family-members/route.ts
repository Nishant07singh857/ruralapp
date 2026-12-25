import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate, forbidden } from '@/lib/api'
import { z } from 'zod'
import { parseBody, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  relationship: z.string().trim().max(100).nullable().optional(),
  dob: z.union([z.string().max(64), z.number()]).nullable().optional(),
  gender: z.string().trim().max(100).nullable().optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/family-members — patient's family
async function GETHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
    if (!gate.session) return gate.response
    const session = gate.session
    if (!session.patientId) return forbidden('Patient authentication required')
    const members = await db.familyMember.findMany({ where: { patientId: session.patientId }, orderBy: { name: 'asc' } })
    return ok({ items: members, total: members.length })
  } catch (error) {
    log.error({ msg: 'family-members error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// POST /api/v1/family-members — add a family member
async function POSTHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
    if (!gate.session) return gate.response
    const session = gate.session
    if (!session.patientId) return forbidden('Patient authentication required')
    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const name = (body.name || '').toString().trim()
    if (!name) return badRequest('name required')
    const rel = (body.relationship || 'Other').toString()

    if (body.dob && isNaN(new Date(body.dob).getTime())) {
      return badRequest('Invalid date format for dob')
    }
    if (body.dob && new Date(body.dob).getTime() > Date.now()) {
      return badRequest('Date of birth cannot be in the future')
    }
    if (rel === 'Self') {
      const existing = await db.familyMember.findFirst({
        where: { patientId: session.patientId, relationship: 'Self' },
      })
      if (existing) return badRequest('A Self member already exists')
    }

    const fm = await db.familyMember.create({
      data: {
        patientId: session.patientId,
        name,
        relationship: rel,
        dob: body.dob ? new Date(body.dob) : null,
        gender: body.gender || null,
      },
    })
    return ok({ familyMember: fm })
  } catch (error) {
    log.error({ msg: 'family-members error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
