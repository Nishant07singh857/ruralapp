import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireSession, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/consents/[id] — consent detail
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const { id } = await ctx.params

  const consent = await db.consent.findUnique({ where: { id } })
  if (!consent) return notFound('Consent not found')
  if (consent.patientId !== session.patientId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return notFound('Consent not found')
  }
  return ok({ consent })
}

// DELETE /api/v1/consents/[id] — revoke consent
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const { id } = await ctx.params

  const consent = await db.consent.findUnique({ where: { id } })
  if (!consent) return notFound('Consent not found')
  if (consent.patientId !== session.patientId) return badRequest('You can only revoke your own consents')
  if (consent.status !== 'ACTIVE') return badRequest('Consent is not active')

  const updated = await db.consent.update({
    where: { id },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })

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
