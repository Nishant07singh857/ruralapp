// GET /api/v1/cold-chain/orders/[id] — evidence chain + patient badge
// state for one order. Viewers: owning patient, fulfilling pharmacy
// staff, assigned delivery partner, admin. Everyone else: 404.
// Photo references never leave the server (hasPhoto only); the badge is
// computed by evaluateEvidenceChain and is false unless the full chain
// is present and clean. Schema additions: ruralapp-180d-parts/B.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, fail, getSession } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import {
  evaluateEvidenceChain,
  isEvidenceRefForScope,
  orderColdChainRequirement,
} from '@/lib/cold-chain'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const order = await dbx.order.findUnique({
    where: { id },
    include: {
      items: { include: { medicine: true } },
      pharmacy: { select: { id: true, userId: true } },
      delivery: { select: { partnerId: true } },
    },
  })
  if (!order) return notFound('Order not found')

  let allowed = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!allowed && session.role === 'PATIENT') {
    const patientId = session.patientId ||
      (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    allowed = !!patientId && order.patientId === patientId
  }
  if (!allowed && session.role === 'DELIVERY_PARTNER') {
    allowed = order.delivery?.partnerId === session.userId
  }
  if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
    allowed = session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!allowed) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      allowed = !!member
    }
  }
  if (!allowed) return notFound('Order not found')

  const requirement = orderColdChainRequirement(
    (order.items || []).map((i: any) => ({ medicine: i.medicine })),
  )

  let entries: any[] = []
  let quarantineStatus: string | null = null
  if (requirement.required) {
    try {
      entries = await dbx.coldChainEvidence.findMany({
        where: { orderId: id },
        orderBy: { recordedAt: 'asc' },
        take: 200,
      })
      const quarantine = await dbx.coldChainQuarantine.findFirst({
        where: { orderId: id },
        orderBy: { createdAt: 'desc' },
      })
      quarantineStatus = quarantine?.status ?? null
    } catch (err) {
      if (isSchemaPendingError(err) || typeof dbx.coldChainEvidence?.findMany !== 'function') {
        return fail(
          { code: 'SCHEMA_PENDING', message: 'Cold-chain evidence storage is not migrated yet' },
          503,
        )
      }
      throw err
    }
  }

  const chain = evaluateEvidenceChain({
    requirement,
    entries: entries.map((e: any) => ({
      checkpoint: e.checkpoint,
      tempC: e.tempC,
      recordedAt: e.recordedAt,
      recordedBy: e.recordedBy,
      source: e.source,
      photoRef: e.photoRef,
      orderId: e.orderId,
    })),
    quarantineStatus,
    orderId: id,
  })

  return ok({
    orderId: id,
    orderCode: order.orderCode,
    required: chain.required,
    range: requirement.required ? { minC: requirement.minC, maxC: requirement.maxC } : null,
    configError: requirement.configError,
    badge: chain.badge,
    complete: chain.complete,
    missingCheckpoints: chain.missingCheckpoints,
    reasons: chain.reasons,
    quarantineStatus,
    excursions: chain.excursions,
    entries: entries.map((e: any) => ({
      id: e.id,
      checkpoint: e.checkpoint,
      tempC: e.tempC,
      source: e.source,
      recordedBy: e.recordedBy,
      recordedAt: e.recordedAt,
      assessment: e.assessment,
      hasPhoto: isEvidenceRefForScope(e.photoRef, id),
    })),
  })
}

export const GET = withObservability({ name: 'cold-chain.order.get' }, getHandler)
