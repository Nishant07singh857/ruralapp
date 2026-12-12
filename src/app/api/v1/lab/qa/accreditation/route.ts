// GET /api/v1/lab/qa/accreditation — NABL accreditation state for the
// caller's lab (admin: ?labId=). Badge is verified+unexpired only
// (lab.ts nablBadge); expired verified accreditation also blocks new
// bookings (accreditationBookingBlockReason — wiring: lab-orders POST
// must consult it alongside licenceBlockReason, see notes.md).
// The accreditation number is exposed only while the badge is verified.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { isAdminRole, isLabStaffRole, nablBadge } from '@/lib/lab'
import { resolveStaffLab } from '@/lib/lab-server'
import { accreditationBookingBlockReason, accreditationState } from '@/lib/lab-qa'
import { z } from 'zod'
import { parseQuery, idSchema } from '@/lib/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const getQuerySchema = z.object({ labId: idSchema.optional() })

async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['LAB_ADMIN', 'LAB_OPERATOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  let lab: any = null
  if (isLabStaffRole(session.role)) {
    lab = await resolveStaffLab(session)
    if (!lab) return fail({ code: 'FORBIDDEN', message: 'Lab profile not found' }, 403)
  } else if (isAdminRole(session.role)) {
    if (!parsedQuery.data.labId) return badRequest('labId is required for admin accreditation')
    lab = await db.lab.findUnique({ where: { id: parsedQuery.data.labId } })
    if (!lab) return badRequest('Lab not found')
  }

  const state = accreditationState(lab)
  const badge = nablBadge(lab)
  const bookingBlock = accreditationBookingBlockReason(lab)

  return ok({
    labId: lab.id,
    state: state.state,
    badgeVerified: badge.verified,
    // Never present an unverified/expired number as a claim.
    nablNumber: badge.number,
    validUntil: state.validUntil,
    newBookingsBlocked: bookingBlock !== null,
    bookingBlockReason: bookingBlock,
  })
}

export const GET = withObservability({ name: 'lab.qa.accreditation' }, getHandler)
