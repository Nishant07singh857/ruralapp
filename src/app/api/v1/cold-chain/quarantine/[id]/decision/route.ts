// POST /api/v1/cold-chain/quarantine/[id]/decision
// Body: { action: 'RELEASE' | 'DISCARD', rationale }
// Pharmacist of the owning pharmacy only (admins cannot release stock —
// same principle as the Schedule H gate). RELEASE requires the latest
// scoped reading back in range. Every decision is audit-logged; a
// RELEASE permits dispensing but never restores the patient badge.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { quarantineTransitionBlockReason, type ReadingAssessment } from '@/lib/cold-chain'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'

const paramsSchema = z.object({ id: idSchema })
const bodySchema = z.object({
  action: z.enum(['RELEASE', 'DISCARD']),
  rationale: longTextSchema,
})

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['PHARMACIST', 'PHARMACY_ADMIN'])
  if (!session) return fail({ code: 'FORBIDDEN', message: 'Pharmacist access required' }, 403)
  const parsedBody = await parseBody(req, bodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const { action, rationale } = parsedBody.data
  if (!rationale.trim()) return badRequest('rationale is required for the pharmacist decision')

  if (typeof dbx.coldChainQuarantine?.findUnique !== 'function') {
    return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain quarantine storage is not migrated yet' }, 503)
  }
  let quarantine
  try {
    quarantine = await dbx.coldChainQuarantine.findUnique({ where: { id } })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain quarantine storage is not migrated yet' }, 503)
    }
    throw err
  }
  if (!quarantine) return notFound('Quarantine record not found')

  // Owning-pharmacy check (owner / doctor-owner / member / verified claim).
  const pharmacy = await db.pharmacy.findUnique({
    where: { id: quarantine.pharmacyId },
    select: { id: true, userId: true, ownerDoctor: { select: { userId: true } } },
  })
  let own = !!pharmacy && (
    pharmacy.userId === session.userId ||
    pharmacy.ownerDoctor?.userId === session.userId ||
    session.pharmacyId === quarantine.pharmacyId
  )
  if (!own) {
    const member = await db.pharmacyMember.findUnique({
      where: { pharmacyId_userId: { pharmacyId: quarantine.pharmacyId, userId: session.userId } },
      select: { id: true },
    })
    own = !!member
  }
  if (!own) return notFound('Quarantine record not found')

  // Latest scoped reading decides RELEASE eligibility.
  let latestAssessment: ReadingAssessment | null = null
  if (action === 'RELEASE') {
    const scopeWhere = quarantine.orderId
      ? { orderId: quarantine.orderId }
      : quarantine.medicineBatchId
        ? { medicineBatchId: quarantine.medicineBatchId }
        : quarantine.pharmacyStockId
          ? { pharmacyStockId: quarantine.pharmacyStockId }
          : null
    if (scopeWhere) {
      const delegate = quarantine.orderId ? dbx.coldChainEvidence : dbx.coldChainTempLog
      const latest = await delegate?.findFirst({
        where: scopeWhere, orderBy: { recordedAt: 'desc' },
      }).catch(() => null)
      latestAssessment = (latest?.assessment as ReadingAssessment) ?? null
    }
  }

  const to = action === 'RELEASE' ? 'RELEASED' : 'DISCARDED'
  const block = quarantineTransitionBlockReason({
    from: quarantine.status, to, actor: 'pharmacist',
    rationale, latestAssessment,
  })
  if (block) return badRequest(block, 'QUARANTINE_TRANSITION')

  const updated = await dbx.coldChainQuarantine.update({
    where: { id },
    data: {
      status: to,
      decidedBy: session.userId,
      decidedAt: new Date(),
      decisionRationale: rationale.trim(),
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: `COLD_CHAIN_QUARANTINE_${to}`,
      resourceType: 'ColdChainQuarantine', resourceId: id,
      metadata: JSON.stringify({
        pharmacyId: quarantine.pharmacyId, orderId: quarantine.orderId,
        medicineBatchId: quarantine.medicineBatchId, pharmacyStockId: quarantine.pharmacyStockId,
        rationale: rationale.trim(), latestAssessment,
      }),
    },
  }).catch(() => undefined)

  return ok({
    quarantine: {
      id: updated.id, status: updated.status,
      decidedBy: updated.decidedBy, decidedAt: updated.decidedAt,
    },
    badgeRestored: false, // an excursion broke the chain; release ≠ badge
  })
}

export const POST = withObservability({ name: 'cold-chain.quarantine.decision' }, postHandler)
