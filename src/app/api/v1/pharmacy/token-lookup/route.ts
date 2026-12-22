import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, badRequest, roleGate } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import { z } from 'zod'
import { parseQuery, parseBody } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  token: z.string().max(4096).optional(),
})


export const runtime = 'nodejs'

async function lookup(req: NextRequest, token: string | null) {
  const gate = await roleGate(req, [ROLES.PHARMACY_ADMIN, ROLES.PHARMACIST])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!token) return badRequest('Token required')

  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)

  // Find today's prescription for this specific pharmacy with the given token
  const prescriptions = await db.prescription.findMany({
    where: { 
      tokenNumber: token,
      pharmacyId: session.pharmacyId,
      createdAt: { gte: startOfDay }
    },
    include: { items: true, patient: { include: { user: { select: safeUserSelect } } }, doctor: { include: { user: { select: safeUserSelect } } } },
    orderBy: { createdAt: 'desc' },
    take: 1
  })

  const prescription = prescriptions[0]

  if (!prescription) return badRequest('Invalid or expired token number')

  return ok({ prescription })
}



async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  return lookup(req, new URL(req.url).searchParams.get('token'))
}

// POST { token } — preferred: token stays out of URL/logs/history.
const postBodySchema = z.object({ token: z.string().trim().min(1).max(64) })
async function POSTHandler(req: NextRequest) {
  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  return lookup(req, parsed.data.token)
}

export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
