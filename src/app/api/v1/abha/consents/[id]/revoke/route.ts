import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import {
  createAbdmGateway, assertConsentTransition, ConsentTransitionError,
  effectiveConsentStatus,
} from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })

// POST /api/v1/abha/consents/[id]/revoke — patient withdraws consent.
// Local revocation is effective IMMEDIATELY (DPDP withdrawal); gateway
// notification is attempted and reported honestly as gatewayNotified —
// a failed/unconfigured gateway never keeps local consent alive.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let artefact: any
  try {
    artefact = await dbx.abdmConsentArtefact.findFirst({
      where: { id, patientId: session.patientId },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'ABDM consent is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!artefact) return notFound('Consent artefact not found')

  const current = effectiveConsentStatus(artefact)
  if (current === 'REVOKED') return ok({ id, status: 'REVOKED', idempotent: true })
  try {
    assertConsentTransition(current, 'REVOKED')
  } catch (err) {
    if (err instanceof ConsentTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  await dbx.abdmConsentArtefact.update({
    where: { id },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })
  await dbx.abdmConsentEvent.create({
    data: {
      artefactId: id, fromStatus: current, toStatus: 'REVOKED',
      actorId: session.userId, actorRole: session.role,
    },
  }).catch(() => undefined)

  let gatewayNotified = false
  const gateway = createAbdmGateway()
  if (gateway.config.configured && artefact.artefactId) {
    try {
      await gateway.revokeConsent(artefact.artefactId)
      gatewayNotified = true
    } catch {
      gatewayNotified = false // local revocation stands; retry via ops
    }
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'ABDM_CONSENT_REVOKED',
      resourceType: 'AbdmConsentArtefact', resourceId: id,
      metadata: JSON.stringify({ gatewayNotified }),
    },
  }).catch(() => undefined)

  return ok({ id, status: 'REVOKED', gatewayNotified })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
