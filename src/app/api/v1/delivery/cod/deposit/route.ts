import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError, paiseNumber } from '@/lib/delivery-ops'
import { allocateDeposit, summarizeCod } from '@/lib/delivery-payout'
import { z } from 'zod'
import { parseBody, paiseSchema, shortTextSchema } from '@/lib/validation'

const postBodySchema = z.object({
  amountPaise: paiseSchema,
  note: shortTextSchema.nullable().optional(),
})

export const runtime = 'nodejs'

// POST /api/v1/delivery/cod/deposit  Body: { amountPaise, note? }
// Partner declares cash deposited (bank/pharmacy). Allocated FIFO to
// open COD rows; rows become DEPOSITED/PARTIALLY_DEPOSITED (MISMATCH
// rows stay flagged). An admin then verifies each row via
// POST /delivery/cod/[id]/verify before it is SETTLED — a partner
// declaration alone never settles cash.
async function handler(req: NextRequest) {
  const session = await requireRole(req, ['DELIVERY_PARTNER'])
  if (!session) return badRequest('Delivery partner authentication required')
  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const amountPaise = BigInt(parsedBody.data.amountPaise)
  if (amountPaise <= 0n) return badRequest('amountPaise must be positive')

  try {
    const result = await dbx.$transaction(async (tx: any) => {
      const rows = await tx.codReconciliation.findMany({
        where: { partnerId: session.userId, status: { not: 'SETTLED' } },
        orderBy: { createdAt: 'asc' },
        take: 500,
      })
      const { allocations, unallocatedPaise } = allocateDeposit(rows, amountPaise)
      if (allocations.length === 0) return { allocations, unallocatedPaise, rows }
      for (const a of allocations) {
        await tx.codReconciliation.update({
          where: { id: a.id },
          data: {
            depositedPaise: a.newDepositedPaise,
            status: a.newStatus,
            depositedAt: new Date(),
            ...(parsedBody.data.note ? { note: parsedBody.data.note.slice(0, 500) } : {}),
          },
        })
      }
      return { allocations, unallocatedPaise, rows }
    })

    if (result.allocations.length === 0) {
      return badRequest('No outstanding COD cash to deposit against', 'NO_COD_OUTSTANDING')
    }
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'COD_DEPOSIT_DECLARED',
        resourceType: 'User',
        resourceId: session.userId,
        metadata: JSON.stringify({
          amountPaise: paiseNumber(amountPaise),
          allocatedRows: result.allocations.length,
          unallocatedPaise: paiseNumber(result.unallocatedPaise),
        }),
      },
    }).catch(() => undefined)

    const remaining = await dbx.codReconciliation.findMany({
      where: { partnerId: session.userId, status: { not: 'SETTLED' } },
      take: 500,
    })
    return ok({
      depositedPaise: paiseNumber(amountPaise - result.unallocatedPaise),
      unallocatedPaise: paiseNumber(result.unallocatedPaise),
      allocations: result.allocations.map((a) => ({
        id: a.id,
        appliedPaise: paiseNumber(a.appliedPaise),
        status: a.newStatus,
      })),
      codOutstandingPaise: paiseNumber(summarizeCod(remaining).outstandingPaise),
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'COD reconciliation is not migrated yet' }, 503)
    }
    throw err
  }
}

export const POST = withObservability({ name: 'delivery.cod.deposit' }, handler)
