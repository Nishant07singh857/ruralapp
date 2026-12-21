import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })

// DELETE /api/v1/insurance/policies/[id] — cancel (soft): claims/pre-auth
// history must survive, so the row is kept with status CANCELLED.
async function DELETEHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let policy: any
  try {
    policy = await dbx.insurancePolicy.findFirst({
      where: { id, patientId: session.patientId },
      select: { id: true, status: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!policy) return notFound('Policy not found')
  if (policy.status === 'CANCELLED') return ok({ id, status: 'CANCELLED', idempotent: true })

  await dbx.insurancePolicy.update({ where: { id }, data: { status: 'CANCELLED' } })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_POLICY_CANCELLED',
      resourceType: 'InsurancePolicy', resourceId: id,
    },
  }).catch(() => undefined)

  return ok({ id, status: 'CANCELLED' })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const DELETE = withApiErrorEnvelope(DELETEHandler)
