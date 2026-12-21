import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { z } from 'zod'
import { assertConsentTransition, ConsentTransitionError } from '@/lib/abdm'
import { authenticateAbdmCallback, parseCallbackJson } from '@/lib/abdm-callback'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const bodySchema = z.object({
  requestId: z.string().trim().max(128).optional(),
  artefactId: z.string().trim().max(256).optional(),
  status: z.enum(['GRANTED', 'DENIED', 'REVOKED', 'EXPIRED']),
  expiryAt: z.string().max(64).optional(),
})

// POST /api/v1/abha/consents/callback — consent-manager artefact
// notifications (granted/denied/revoked/expired). Secret + fresh
// timestamp + single-use nonce authenticated (replay = 409, stale =
// 401; HMAC signature when ABDM_CALLBACK_SIGNING_SECRET is set); state
// machine enforced — an illegal transition is a 409, never applied.
async function POSTHandler(req: NextRequest) {
  const auth = await authenticateAbdmCallback(req, 'consent')
  if (!auth.ok) return auth.response

  const parsed = bodySchema.safeParse(parseCallbackJson(auth.rawBody))
  if (!parsed.success) return badRequest('Invalid callback payload')
  const { requestId, artefactId, status, expiryAt } = parsed.data
  if (!requestId && !artefactId) return badRequest('requestId or artefactId required')

  let artefact: any
  try {
    artefact = await dbx.abdmConsentArtefact.findFirst({
      where: artefactId ? { artefactId } : { requestId },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'ABDM consent schema not migrated yet' }, 503)
    }
    throw err
  }
  if (!artefact) return fail({ code: 'NOT_FOUND', message: 'No consent artefact matches this callback' }, 404)

  if (artefact.status === status) {
    return ok({ id: artefact.id, status, idempotent: true })
  }
  try {
    assertConsentTransition(artefact.status, status)
  } catch (err) {
    if (err instanceof ConsentTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  const expiry = expiryAt ? new Date(expiryAt) : null
  try {
    const applied = await dbx.abdmConsentArtefact.updateMany({
      where: { id: artefact.id, status: artefact.status },
      data: {
        status,
        artefactId: artefactId ?? artefact.artefactId,
        grantedAt: status === 'GRANTED' ? new Date() : artefact.grantedAt,
        revokedAt: status === 'REVOKED' ? new Date() : artefact.revokedAt,
        ...(expiry && !Number.isNaN(expiry.getTime()) ? { expiryAt: expiry } : {}),
      },
    })
    if (applied.count !== 1) {
      return fail({ code: 'CONSENT_STATE_CHANGED', message: 'Consent state changed concurrently; refusing to apply callback' }, 409)
    }
    await dbx.abdmConsentEvent.create({
      data: {
        artefactId: artefact.id, fromStatus: artefact.status, toStatus: status,
        actorId: null, actorRole: 'ABDM_GATEWAY',
        metadata: JSON.stringify({ requestId: requestId ?? null, artefactId: artefactId ?? null }),
      },
    }).catch(() => undefined)
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'ABDM consent schema not migrated yet' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: null, actorRole: 'ABDM_GATEWAY',
      action: `ABDM_CONSENT_${status}`,
      resourceType: 'AbdmConsentArtefact', resourceId: artefact.id,
      metadata: JSON.stringify({ from: artefact.status, to: status }),
    },
  }).catch(() => undefined)

  return ok({ id: artefact.id, status })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
