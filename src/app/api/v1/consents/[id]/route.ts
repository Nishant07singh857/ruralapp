import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { recordConsentEvent } from '@/lib/consent'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const deleteParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/consents/[id] — consent detail
async function GETHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await ctx.params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const consent = await db.consent.findUnique({ where: { id } })
  if (!consent) return notFound('Consent not found')
  if (consent.patientId !== session.patientId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return notFound('Consent not found')
  }
  return ok({ consent })
}

// DELETE /api/v1/consents/[id] — revoke consent
async function DELETEHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await ctx.params, deleteParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const consent = await db.consent.findUnique({ where: { id } })
  if (!consent) return notFound('Consent not found')
  if (consent.patientId !== session.patientId) return badRequest('You can only revoke your own consents')
  if (consent.status !== 'ACTIVE') return badRequest('Consent is not active')

  const updated = await db.consent.update({
    where: { id },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })

  await recordConsentEvent(consent.id, 'REVOKED', session.userId,
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null)
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'CONSENT_REVOKED',
      resourceType: 'Consent',
      resourceId: consent.id,
      metadata: JSON.stringify({ granteeType: consent.granteeType, granteeId: consent.granteeId, scope: consent.scope }),
    },
  })

  return ok({ consent: updated })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const DELETE = withApiErrorEnvelope(DELETEHandler)
