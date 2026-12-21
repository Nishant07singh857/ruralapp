import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema, intStringSchema } from '@/lib/validation'
import {
  generateSettlement,
  previousCompletedCycle,
  weeklyCycleFor,
  SettlementError,
} from '@/lib/settlement'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const getQuerySchema = z.object({
  status: z.enum(['DRAFT', 'APPROVED', 'PAID', 'FAILED', 'CANCELLED']).optional(),
  pharmacyId: idSchema.optional(),
  page: intStringSchema.optional(),
  limit: intStringSchema.optional(),
})

const postBodySchema = z.object({
  pharmacyId: idSchema.optional(),
  // Any date inside the target week (ISO); defaults to last completed cycle.
  cycleDate: z.string().max(64).optional(),
})

function serializeSettlement(s: any) {
  return {
    id: s.id,
    pharmacyId: s.pharmacyId,
    pharmacyName: s.pharmacy?.name ?? null,
    cycleKey: s.cycleKey,
    periodStart: s.periodStart,
    periodEnd: s.periodEnd,
    status: s.status,
    orderCount: s.orderCount,
    grossPaise: Number(s.grossPaise),
    deliveryFeePaise: Number(s.deliveryFeePaise),
    refundPaise: Number(s.refundPaise),
    commissionPaise: Number(s.commissionPaise),
    gstOnCommissionPaise: Number(s.gstOnCommissionPaise),
    tdsPaise: Number(s.tdsPaise),
    netPayablePaise: Number(s.netPayablePaise),
    approvedBy: s.approvedBy ?? null,
    approvedAt: s.approvedAt ?? null,
    payout: s.payout
      ? {
          id: s.payout.id,
          status: s.payout.status,
          amountPaise: Number(s.payout.amountPaise),
          providerRef: s.payout.providerRef ?? null,
          failureReason: s.payout.failureReason ?? null,
          paidAt: s.payout.paidAt ?? null,
        }
      : null,
    createdAt: s.createdAt,
  }
}

// GET /api/v1/admin/settlements — list settlements (admin only).
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const page = Math.max(1, parsed.data.page ?? 1)
  const limit = Math.min(200, Math.max(1, parsed.data.limit ?? 50))
  const where: any = {}
  if (parsed.data.status) where.status = parsed.data.status
  if (parsed.data.pharmacyId) where.pharmacyId = parsed.data.pharmacyId

  const prisma = db as any
  const [items, total] = await Promise.all([
    prisma.settlement.findMany({
      where,
      include: {
        pharmacy: { select: { id: true, name: true } },
        payout: true,
      },
      orderBy: { periodStart: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.settlement.count({ where }),
  ])
  return ok({ items: items.map(serializeSettlement), total, page, limit })
}

// POST /api/v1/admin/settlements — generate DRAFT settlement(s) for a cycle.
// Money write: MFA step-up required, same as approve/payout.
// With pharmacyId: just that pharmacy. Without: every APPROVED pharmacy.
// Idempotent per (pharmacy, cycle) — re-running returns existing rows.
async function POSTHandler(req: NextRequest) {
  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'generating settlements')
  if (mfaGate) return mfaGate

  let cycle = previousCompletedCycle()
  if (parsed.data.cycleDate) {
    const date = new Date(parsed.data.cycleDate)
    if (Number.isNaN(date.getTime())) return badRequest('cycleDate is not a valid date')
    cycle = weeklyCycleFor(date)
    if (cycle.periodEnd > new Date()) {
      return badRequest('Cannot generate a settlement for a cycle that has not ended yet')
    }
  }

  const pharmacyIds = parsed.data.pharmacyId
    ? [parsed.data.pharmacyId]
    : (
        await db.pharmacy.findMany({
          where: { verificationStatus: 'APPROVED' },
          select: { id: true },
        })
      ).map((p) => p.id)

  const results: any[] = []
  for (const pharmacyId of pharmacyIds) {
    try {
      const { settlement, created } = await generateSettlement({
        pharmacyId,
        cycle,
        actorId: session.userId,
      })
      results.push({ pharmacyId, created, settlement: serializeSettlement(settlement) })
    } catch (err: any) {
      if (err instanceof SettlementError) {
        results.push({ pharmacyId, created: false, error: err.message, code: err.code })
      } else {
        throw err
      }
    }
  }
  return ok({ cycleKey: cycle.cycleKey, periodStart: cycle.periodStart, periodEnd: cycle.periodEnd, results })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
