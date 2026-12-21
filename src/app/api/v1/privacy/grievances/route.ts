import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, requireSession } from '@/lib/api'
import { rateLimit } from '@/lib/rate-limit'
import { pendingDelegate, DPDP_SCHEMA_PENDING, grievanceSla, grievanceOfficer } from '@/lib/data-rights'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const postSchema = z.object({
  category: z.enum(['PRIVACY', 'CONSENT', 'DATA_ACCESS', 'ERASURE', 'SERVICE', 'OTHER']),
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(3).max(4000),
})

// POST /api/v1/privacy/grievances — submit a grievance (DPDP grievance
// redressal). SLA timestamps are stamped at creation and shown to the user.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')
  if (!rateLimit(`grievance:${session.userId}`, 10, 86400)) {
    return NextResponse.json(
      { success: false, error: { code: 'RATE_LIMITED', message: 'Too many grievances today.' } },
      { status: 429 },
    )
  }
  const parsed = await parseBody(req, postSchema)
  if (!parsed.ok) return parsed.response

  const grievances = await pendingDelegate('grievance')
  if (!grievances) return NextResponse.json(DPDP_SCHEMA_PENDING, { status: 503 })

  const now = new Date()
  const sla = grievanceSla(now)
  const grievance = await grievances.create({
    data: {
      userId: session.userId, patientId: session.patientId ?? null,
      category: parsed.data.category, subject: parsed.data.subject,
      description: parsed.data.description, status: 'OPEN',
      acknowledgeBy: sla.acknowledgeBy, resolveBy: sla.resolveBy,
    },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'GRIEVANCE_SUBMITTED',
      resourceType: 'Grievance', resourceId: grievance.id,
      metadata: JSON.stringify({ category: parsed.data.category }),
    },
  })
  return ok({ grievance, officer: grievanceOfficer() }, 201)
}

// GET /api/v1/privacy/grievances — own grievances + published officer contact.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')
  const grievances = await pendingDelegate('grievance')
  if (!grievances) {
    // Officer contact must be publishable even before the model lands.
    return ok({ items: [], officer: grievanceOfficer(), schemaPending: true })
  }
  const items = await grievances.findMany({
    where: { userId: session.userId }, orderBy: { createdAt: 'desc' }, take: 50,
  })
  return ok({ items, officer: grievanceOfficer() })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
export const GET = withApiErrorEnvelope(GETHandler)
