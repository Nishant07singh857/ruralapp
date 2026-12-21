import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError, paiseNumber } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, shortTextSchema } from '@/lib/validation'

const bodySchema = z.object({
  // SETTLE: cash verified. For MISMATCH rows the admin must also send
  // acceptMismatch=true with a note (shortage written off / recovered).
  action: z.enum(['SETTLE']),
  acceptMismatch: z.boolean().optional(),
  note: shortTextSchema.nullable().optional(),
})
const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'

// POST /api/v1/delivery/cod/[id]/verify — admin verifies deposited
// COD cash and settles the row. Requires deposited >= collected,
// unless it is a mismatch row the admin explicitly accepts.
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const parsedBody = await parseBody(req, bodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const { id } = parsedParams.data

  try {
    const row = await dbx.codReconciliation.findUnique({ where: { id } })
    if (!row) return notFound('COD entry not found')
    if (row.status === 'SETTLED') return badRequest('COD entry already settled')
    const mismatch = row.collectedPaise !== row.expectedPaise
    if (row.depositedPaise < row.collectedPaise) {
      return badRequest(
        `Deposited ${paiseNumber(row.depositedPaise)} paise is less than collected ${paiseNumber(row.collectedPaise)} paise`,
        'COD_UNDER_DEPOSITED',
      )
    }
    if (mismatch && !parsedBody.data.acceptMismatch) {
      return badRequest(
        'Collected differs from expected; send acceptMismatch=true with a note to settle',
        'COD_MISMATCH_UNRESOLVED',
      )
    }
    const updated = await dbx.codReconciliation.update({
      where: { id },
      data: {
        status: 'SETTLED',
        verifiedBy: session.userId,
        verifiedAt: new Date(),
        ...(parsedBody.data.note ? { note: parsedBody.data.note.slice(0, 500) } : {}),
      },
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'COD_SETTLED',
        resourceType: 'CodReconciliation',
        resourceId: id,
        metadata: JSON.stringify({
          partnerId: row.partnerId,
          expectedPaise: paiseNumber(row.expectedPaise),
          collectedPaise: paiseNumber(row.collectedPaise),
          depositedPaise: paiseNumber(row.depositedPaise),
          mismatch,
          acceptMismatch: !!parsedBody.data.acceptMismatch,
        }),
      },
    }).catch(() => undefined)
    return ok({
      cod: {
        id: updated.id,
        status: updated.status,
        expectedPaise: paiseNumber(updated.expectedPaise),
        collectedPaise: paiseNumber(updated.collectedPaise),
        depositedPaise: paiseNumber(updated.depositedPaise),
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'COD reconciliation is not migrated yet' }, 503)
    }
    throw err
  }
}

export const POST = withObservability({ name: 'delivery.cod.verify' }, handler)
