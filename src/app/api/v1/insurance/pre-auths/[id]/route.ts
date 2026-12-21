import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { assertPreAuthTransition, InsuranceTransitionError } from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })
const patchBodySchema = z.object({ action: z.enum(['cancel']) })

// PATCH /api/v1/insurance/pre-auths/[id] — patient actions. Only cancel:
// decision statuses belong to the TPA/admin, never the patient.
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const parsed = await parseBody(req, patchBodySchema)
  if (!parsed.ok) return parsed.response

  let preAuth: any
  try {
    preAuth = await dbx.insurancePreAuth.findFirst({
      where: { id, patientId: session.patientId }, select: { id: true, status: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!preAuth) return notFound('Pre-auth not found')

  try {
    assertPreAuthTransition(preAuth.status, 'CANCELLED')
  } catch (err) {
    if (err instanceof InsuranceTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  await dbx.insurancePreAuth.update({ where: { id }, data: { status: 'CANCELLED' } })
  await dbx.insuranceStatusHistory.create({
    data: {
      entityType: 'PREAUTH', entityId: id, fromStatus: preAuth.status, toStatus: 'CANCELLED',
      actorId: session.userId, actorRole: session.role, source: 'PATIENT',
    },
  }).catch(() => undefined)
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_PREAUTH_CANCELLED',
      resourceType: 'InsurancePreAuth', resourceId: id,
    },
  }).catch(() => undefined)

  return ok({ id, status: 'CANCELLED' })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const PATCH = withApiErrorEnvelope(PATCHHandler)
