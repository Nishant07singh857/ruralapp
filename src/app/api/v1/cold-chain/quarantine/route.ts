// GET /api/v1/cold-chain/quarantine — quarantine queue for the caller's
// pharmacy (admin: all, optional ?pharmacyId= / ?status=).
// Decisions: POST /cold-chain/quarantine/[id]/decision (pharmacist only).

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { QUARANTINE_STATUSES } from '@/lib/cold-chain'
import { z } from 'zod'
import { parseQuery, idSchema, queryIntSchema } from '@/lib/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const getQuerySchema = z.object({
  pharmacyId: idSchema.optional(),
  status: z.enum(QUARANTINE_STATUSES).optional(),
  limit: queryIntSchema(1, 200).optional(),
})

async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  let pharmacyId = parsedQuery.data.pharmacyId ?? null
  if (!isAdmin) {
    const own = await db.pharmacy.findFirst({
      where: { OR: [{ userId: session.userId }, { ownerDoctor: { userId: session.userId } }] },
      select: { id: true },
    })
    const member = own
      ? null
      : await db.pharmacyMember.findFirst({ where: { userId: session.userId }, select: { pharmacyId: true } })
    pharmacyId = own?.id ?? member?.pharmacyId ?? session.pharmacyId ?? null
    if (!pharmacyId) return fail({ code: 'FORBIDDEN', message: 'Pharmacy profile not found' }, 403)
  }

  let rows: any[]
  try {
    rows = await dbx.coldChainQuarantine.findMany({
      where: {
        ...(pharmacyId ? { pharmacyId } : {}),
        ...(parsedQuery.data.status ? { status: parsedQuery.data.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: parsedQuery.data.limit ?? 100,
    })
  } catch (err) {
    if (isSchemaPendingError(err) || typeof dbx.coldChainQuarantine?.findMany !== 'function') {
      return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain quarantine storage is not migrated yet' }, 503)
    }
    throw err
  }

  return ok({
    items: rows.map((r: any) => ({
      id: r.id, pharmacyId: r.pharmacyId, orderId: r.orderId,
      medicineBatchId: r.medicineBatchId, pharmacyStockId: r.pharmacyStockId,
      status: r.status, reason: r.reason,
      decidedBy: r.decidedBy, decidedAt: r.decidedAt, decisionRationale: r.decisionRationale,
      createdAt: r.createdAt, updatedAt: r.updatedAt,
    })),
  })
}

export const GET = withObservability({ name: 'cold-chain.quarantine.get' }, getHandler)
