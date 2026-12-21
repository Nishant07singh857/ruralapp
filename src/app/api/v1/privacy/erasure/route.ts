import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, requireSession } from '@/lib/api'
import { rateLimit } from '@/lib/rate-limit'
import { pendingDelegate, DPDP_SCHEMA_PENDING, erasurePlan } from '@/lib/data-rights'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const postSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
  confirm: z.literal(true),
})

async function resolvePatientId(session: { userId: string; patientId?: string }) {
  return session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    || null
}

// POST /api/v1/privacy/erasure — request erasure (DPDP right to erasure).
// Creates a tracked request for admin review; nothing is deleted until an
// admin approves and executes (legal-retention exceptions in erasurePlan()).
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')
  const patientId = await resolvePatientId(session)
  if (!patientId) return badRequest('Patient account required')
  if (!rateLimit(`dpdp-erasure:${session.userId}`, 3, 86400)) {
    return NextResponse.json(
      { success: false, error: { code: 'RATE_LIMITED', message: 'Too many erasure requests.' } },
      { status: 429 },
    )
  }
  const parsed = await parseBody(req, postSchema)
  if (!parsed.ok) return parsed.response

  const requests = await pendingDelegate('dataRightsRequest')
  if (!requests) return NextResponse.json(DPDP_SCHEMA_PENDING, { status: 503 })

  const open = await requests.findFirst({
    where: { patientId, type: 'ERASURE', status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'EXECUTING'] } },
  })
  if (open) return ok({ request: open, alreadyOpen: true })

  const request = await requests.create({
    data: {
      patientId, userId: session.userId, type: 'ERASURE', status: 'PENDING',
      reason: parsed.data.reason ?? null,
    },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'DPDP_ERASURE_REQUESTED',
      resourceType: 'DataRightsRequest', resourceId: request.id,
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  })
  return ok({ request, retentionExceptions: erasurePlan().filter((s) => s.action === 'RETAIN_LEGAL') }, 201)
}

// GET /api/v1/privacy/erasure — own request status tracking.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')
  const patientId = await resolvePatientId(session)
  if (!patientId) return badRequest('Patient account required')
  const requests = await pendingDelegate('dataRightsRequest')
  if (!requests) return NextResponse.json(DPDP_SCHEMA_PENDING, { status: 503 })
  const items = await requests.findMany({
    where: { patientId, type: 'ERASURE' }, orderBy: { createdAt: 'desc' }, take: 20,
  })
  return ok({ items })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
export const GET = withApiErrorEnvelope(GETHandler)
