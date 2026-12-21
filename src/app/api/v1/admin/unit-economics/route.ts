import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseQuery, intStringSchema } from '@/lib/validation'
import { computeUnitEconomics, costAssumptionsFromEnv } from '@/lib/unit-economics'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const getQuerySchema = z.object({
  days: intStringSchema.optional(),
})

export const runtime = 'nodejs'

// GET /api/v1/admin/unit-economics?days=30 — per-order infra+vendor cost
// from REAL aggregates (Order fees, successful Payments, wallet ledger)
// × labelled cost assumptions (COST_* env, docs/COST_MODEL.md).
//
// Honesty: OTP SMS / WhatsApp / AI / Maps call counts are not instrumented
// as DomainEvents yet, so those lines are EXCLUDED (named in
// excludedLines) rather than estimated. Zero orders => perOrder null.
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const daysParam = Number(req.nextUrl.searchParams.get('days') || 30)
  const days = Number.isFinite(daysParam) ? Math.min(90, Math.max(1, Math.trunc(daysParam))) : 30
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  const [orderAgg, deliveredCount, onlineAgg, codCount, walletByType] = await Promise.all([
    db.order.aggregate({
      where: { createdAt: { gte: since } },
      _count: true,
      _sum: { totalAmount: true, platformFee: true, deliveryFee: true },
    }),
    db.order.count({ where: { status: 'DELIVERED', updatedAt: { gte: since } } }),
    db.payment.aggregate({
      where: { status: 'SUCCESS', method: { not: 'COD' }, createdAt: { gte: since } },
      _count: true,
      _sum: { amount: true },
    }),
    db.payment.count({
      where: { status: 'SUCCESS', method: 'COD', createdAt: { gte: since } },
    }),
    db.walletTransaction.groupBy({
      by: ['type'],
      where: { createdAt: { gte: since } },
      _count: true,
      _sum: { amountPaise: true },
    }),
  ])

  let walletCredits = 0n
  let walletDebits = 0n
  let walletRefunds = 0n
  let walletTxCount = 0
  for (const row of walletByType) {
    const sum = row._sum.amountPaise ?? 0n
    walletTxCount += row._count
    if (sum > 0n) walletCredits += sum
    else walletDebits += sum
    if (row.type === 'REFUND') walletRefunds += sum
  }

  const { assumptions, overridden } = costAssumptionsFromEnv(process.env)
  const result = computeUnitEconomics(
    {
      ordersCount: orderAgg._count,
      deliveredCount,
      gmvPaise: orderAgg._sum.totalAmount ?? 0n,
      platformFeePaise: orderAgg._sum.platformFee ?? 0n,
      deliveryFeePaise: orderAgg._sum.deliveryFee ?? 0n,
      onlinePaidPaise: onlineAgg._sum.amount ?? 0n,
      onlinePaymentsCount: onlineAgg._count,
      codPaymentsCount: codCount,
      // Not instrumented yet — excluded, never estimated. See excludedLines.
      otpSmsCount: 0,
      whatsappCount: 0,
      aiCallsCount: 0,
      mapsCallsCount: 0,
      walletCreditsPaise: walletCredits,
      walletDebitsPaise: walletDebits,
      walletRefundsPaise: walletRefunds,
      walletTransactionsCount: walletTxCount,
    },
    assumptions,
    days,
    [
      'OTP SMS (MSG91): send count not instrumented — emit otp_sent DomainEvent to include',
      'WhatsApp: send count not instrumented — emit whatsapp_sent DomainEvent to include',
      'AI calls: call count not instrumented — emit ai_call DomainEvent to include',
      'Maps/geocoding: no Maps vendor wired (haversine in-app) — count is genuinely 0 today',
    ],
  )

  return ok({
    ...result,
    since: since.toISOString(),
    codPaymentsCount: codCount,
    assumptionSource: overridden.length
      ? `COST_* env overrides: ${overridden.join(', ')}; rest are labelled defaults (docs/COST_MODEL.md)`
      : 'Labelled defaults — no COST_* env overrides set (docs/COST_MODEL.md)',
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
