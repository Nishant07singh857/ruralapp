import { NextRequest } from 'next/server'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError, paiseNumber } from '@/lib/delivery-ops'
import { summarizeCod, summarizeEarnings } from '@/lib/delivery-payout'
import { z } from 'zod'
import { parseQuery, idSchema } from '@/lib/validation'

const getQuerySchema = z.object({
  partnerId: idSchema.optional(),
})

export const runtime = 'nodejs'

// GET /api/v1/delivery/earnings — partner's real payout ledger +
// COD cash position. Admins may pass ?partnerId=. Amounts are integer
// paise. Until the ledger tables are migrated this returns an honest
// 503 SCHEMA_PENDING — never mock earnings.
async function handler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Delivery partner authentication required')
  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  const partnerId = isAdmin && parsedQuery.data.partnerId ? parsedQuery.data.partnerId : session.userId

  try {
    const [payouts, codRows] = await Promise.all([
      dbx.deliveryPayout.findMany({
        where: { partnerId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      dbx.codReconciliation.findMany({
        where: { partnerId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    ])
    const earnings = summarizeEarnings(payouts)
    const cod = summarizeCod(codRows)
    return ok({
      partnerId,
      summary: {
        todayPaise: paiseNumber(earnings.todayPaise),
        last7DaysPaise: paiseNumber(earnings.last7DaysPaise),
        thisMonthPaise: paiseNumber(earnings.thisMonthPaise),
        lifetimePaise: paiseNumber(earnings.lifetimePaise),
        pendingPaise: paiseNumber(earnings.pendingPaise),
        paidPaise: paiseNumber(earnings.paidPaise),
        deliveries: earnings.deliveries,
      },
      cod: {
        expectedPaise: paiseNumber(cod.expectedPaise),
        collectedPaise: paiseNumber(cod.collectedPaise),
        depositedPaise: paiseNumber(cod.depositedPaise),
        outstandingPaise: paiseNumber(cod.outstandingPaise),
        mismatchCount: cod.mismatchCount,
        mismatchPaise: paiseNumber(cod.mismatchPaise),
        openCount: cod.openCount,
      },
      payouts: payouts.slice(0, 50).map((p: any) => ({
        id: p.id,
        orderId: p.orderId,
        deliveryId: p.deliveryId,
        baseFeePaise: paiseNumber(p.baseFeePaise),
        distanceFeePaise: paiseNumber(p.distanceFeePaise),
        codHandlingPaise: paiseNumber(p.codHandlingPaise),
        totalPaise: paiseNumber(p.totalPaise),
        distanceKm: p.distanceKm,
        status: p.status,
        periodKey: p.periodKey,
        createdAt: p.createdAt,
        paidAt: p.paidAt ?? null,
      })),
      codEntries: codRows.slice(0, 50).map((c: any) => ({
        id: c.id,
        orderId: c.orderId,
        expectedPaise: paiseNumber(c.expectedPaise),
        collectedPaise: paiseNumber(c.collectedPaise),
        depositedPaise: paiseNumber(c.depositedPaise),
        status: c.status,
        createdAt: c.createdAt,
        depositedAt: c.depositedAt ?? null,
      })),
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Payout ledger is not migrated yet' }, 503)
    }
    throw err
  }
}

export const GET = withObservability({ name: 'delivery.earnings' }, handler)
