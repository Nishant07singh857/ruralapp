import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate, forbidden } from '@/lib/api'
import { z } from 'zod'
import { parseBody, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const patchBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  relationship: z.string().trim().max(100).nullable().optional(),
  dob: z.union([z.string().max(64), z.number()]).nullable().optional(),
  gender: z.string().trim().max(100).nullable().optional(),
})

export const runtime = 'nodejs'

async function ownMember(req: NextRequest, id: string) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return { response: gate.response }
  const session = gate.session
  if (!session.patientId) return { response: forbidden('Patient authentication required') }
  const member = await db.familyMember.findFirst({
    where: { id, patientId: session.patientId },
  })
  if (!member) return { response: notFound('Family member not found') }
  return { session, member }
}

// PATCH /api/v1/family-members/[id] — edit own family member
async function PATCHHandler(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const own = await ownMember(req, id)
  if (!own.member) return own.response
  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const data: any = {}
  if (body.name !== undefined) {
    const name = (body.name || '').toString().trim()
    if (!name) return badRequest('name required')
    data.name = name
  }
  if (body.relationship !== undefined) data.relationship = body.relationship || 'Other'
  if (body.dob !== undefined) {
    if (body.dob && isNaN(new Date(body.dob).getTime())) {
      return badRequest('Invalid date format for dob')
    }
    if (body.dob && new Date(body.dob).getTime() > Date.now()) {
      return badRequest('Date of birth cannot be in the future')
    }
    data.dob = body.dob ? new Date(body.dob) : null
  }
  if (body.gender !== undefined) data.gender = body.gender || null
  if (data.relationship === 'Self') {
    const existing = await db.familyMember.findFirst({
      where: {
        patientId: own.session!.patientId!,
        relationship: 'Self',
        NOT: { id },
      },
    })
    if (existing) return badRequest('A Self member already exists')
  }
  const fm = await db.familyMember.update({ where: { id }, data })
  return ok({ familyMember: fm })
}

// DELETE /api/v1/family-members/[id] — remove own family member
async function DELETEHandler(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const own = await ownMember(req, id)
  if (!own.member) return own.response
  await db.familyMember.delete({ where: { id } })
  return ok({ deleted: true })
}

export const PATCH = withApiErrorEnvelope(PATCHHandler)
export const DELETE = withApiErrorEnvelope(DELETEHandler)
