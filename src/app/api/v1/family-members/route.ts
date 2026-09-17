import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/family-members — patient's family
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const members = await db.familyMember.findMany({ where: { patientId: session.patientId }, orderBy: { name: 'asc' } })
  return ok({ items: members, total: members.length })
}

// POST /api/v1/family-members — add a family member
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const body = await req.json().catch(() => ({} as any))
  const name = (body.name || '').toString().trim()
  if (!name) return badRequest('name required')
  const rel = (body.relationship || 'Other').toString()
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
}
