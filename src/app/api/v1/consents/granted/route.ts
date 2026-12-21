import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, sessionGate } from '@/lib/api'
import { ROLES } from '@/lib/constants';
import { z } from 'zod'
import { parseQuery, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  granteeId: idSchema.optional(),
  granteeType: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/consents/granted — consents granted TO this doctor/family/pharmacy/lab
// Caller must be a DOCTOR (uses doctorId), PHARMACY_ADMIN (uses pharmacyId), or LAB_OPERATOR (uses ?labId=).
// Returns patient IDs + names that have granted the caller access.
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  const url = new URL(req.url)
  // The grantee's id + type derived from session
  let granteeId: string | null = null
  let granteeType: string | null = null

  if (session.role === ROLES.DOCTOR && session.doctorId) {
    granteeId = session.doctorId
    granteeType = 'DOCTOR'
  } else if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) {
    if (session.pharmacyId) {
      granteeId = session.pharmacyId
      granteeType = 'PHARMACY'
    }
  } else if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN) {
    // Admin: allow explicit query for any grantee
    granteeId = url.searchParams.get('granteeId')
    granteeType = url.searchParams.get('granteeType')
    if (!granteeId || !granteeType) return badRequest('granteeId and granteeType required for admin')
  } else {
    return badRequest('Only doctors, pharmacy admins, or admins can view granted consents')
  }

  if (!granteeId || !granteeType) return badRequest('Could not resolve grantee')

  // Fetch active consents (and not expired)
  const consents = await db.consent.findMany({
    where: {
      granteeId,
      granteeType,
      status: 'ACTIVE',
    },
    orderBy: { grantedAt: 'desc' },
  })

  // Filter expired
  const now = new Date()
  const live = consents.filter((c) => !c.expiresAt || new Date(c.expiresAt) >= now)

  // Resolve patient names
  const patientIds = Array.from(new Set(live.map((c) => c.patientId)))
  const patients = await db.patient.findMany({
    where: { id: { in: patientIds } },
    include: { user: { select: { name: true, email: true } } },
  })
  const patientMap = new Map(patients.map((p) => [p.id, p]))

  const items = live.map((c) => ({
    id: c.id,
    patientId: c.patientId,
    patientName: patientMap.get(c.patientId)?.user?.name || 'Unknown patient',
    scope: c.scope,
    grantedAt: c.grantedAt,
    expiresAt: c.expiresAt,
  }))

  return ok({ items, total: items.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
