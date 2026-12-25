import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema, intStringSchema } from '@/lib/validation'
import { previousCompletedCycle, weeklyCycleFor } from '@/lib/settlement'
import {
  generatePartnerSettlement,
  PartnerSettlementError,
  type PartnerType,
} from '@/lib/partner-settlement'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const getQuerySchema = z.object({
  partnerType: z.enum(['DOCTOR', 'LAB']).optional(),
  status: z.enum(['DRAFT', 'APPROVED', 'PAID', 'FAILED', 'CANCELLED']).optional(),
  partnerId: idSchema.optional(),
  page: intStringSchema.optional(),
  limit: intStringSchema.optional(),
})

const postBodySchema = z.object({
  partnerType: z.enum(['DOCTOR', 'LAB']).optional(),
  partnerId: idSchema.optional(),
  cycleDate: z.string().max(64).optional(),
})

function serializePartnerSettlement(s: any) {
  return {
    id: s.id,
    partnerType: s.partnerType,
    partnerId: s.partnerType === 'DOCTOR' ? s.doctorId : s.labId,
    partnerName: s.doctor?.user?.name ?? s.lab?.name ?? null,
    cycleKey: s.cycleKey,
    periodStart: s.periodStart,
    periodEnd: s.periodEnd,
    status: s.status,
    itemCount: s.itemCount,
    grossPaise: Number(s.grossPaise),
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

// GET /api/v1/admin/partner-settlements — doctor/lab settlements (admin).
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response

  const page = Math.max(1, parsed.data.page ?? 1)
  const limit = Math.min(200, Math.max(1, parsed.data.limit ?? 50))
  const where: any = {}
  if (parsed.data.partnerType) where.partnerType = parsed.data.partnerType
  if (parsed.data.status) where.status = parsed.data.status
  if (parsed.data.partnerId) {
    where.OR = [{ doctorId: parsed.data.partnerId }, { labId: parsed.data.partnerId }]
  }

  const prisma = db as any
  const [items, total] = await Promise.all([
    prisma.partnerSettlement.findMany({
      where,
      include: {
        doctor: { select: { id: true, user: { select: { name: true } } } },
        lab: { select: { id: true, name: true } },
        payout: true,
      },
      orderBy: { periodStart: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.partnerSettlement.count({ where }),
  ])
  return ok({ items: items.map(serializePartnerSettlement), total, page, limit })
}

// POST /api/v1/admin/partner-settlements — generate DRAFT doctor/lab
// settlement(s). MFA step-up (money write, same as pharmacy generate).
// With partnerType+partnerId: just that partner. Without: every
// APPROVED doctor and lab. Idempotent per (partner, cycle). Only
// paymentStatus=PAID rows settle — see lib/partner-settlement.
async function POSTHandler(req: NextRequest) {
  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'generating partner settlements')
  if (mfaGate) return mfaGate

  if (Boolean(parsed.data.partnerType) !== Boolean(parsed.data.partnerId)) {
    return badRequest('partnerType and partnerId must be sent together')
  }

  let cycle = previousCompletedCycle()
  if (parsed.data.cycleDate) {
    const date = new Date(parsed.data.cycleDate)
    if (Number.isNaN(date.getTime())) return badRequest('cycleDate is not a valid date')
    cycle = weeklyCycleFor(date)
    if (cycle.periodEnd > new Date()) {
      return badRequest('Cannot generate a settlement for a cycle that has not ended yet')
    }
  }

  const targets: Array<{ partnerType: PartnerType; partnerId: string }> =
    parsed.data.partnerType && parsed.data.partnerId
      ? [{ partnerType: parsed.data.partnerType, partnerId: parsed.data.partnerId }]
      : [
          ...(
            await db.doctor.findMany({
              where: { verificationStatus: 'APPROVED' },
              select: { id: true },
            })
          ).map((d) => ({ partnerType: 'DOCTOR' as PartnerType, partnerId: d.id })),
          ...(
            await db.lab.findMany({
              where: { verificationStatus: 'APPROVED' },
              select: { id: true },
            })
          ).map((l) => ({ partnerType: 'LAB' as PartnerType, partnerId: l.id })),
        ]

  const results: any[] = []
  for (const target of targets) {
    try {
      const { settlement, created } = await generatePartnerSettlement({
        ...target,
        cycle,
        actorId: session.userId,
      })
      results.push({ ...target, created, settlement: serializePartnerSettlement(settlement) })
    } catch (err: any) {
      if (err instanceof PartnerSettlementError) {
        results.push({ ...target, created: false, error: err.message, code: err.code })
      } else {
        throw err
      }
    }
  }
  return ok({
    cycleKey: cycle.cycleKey,
    periodStart: cycle.periodStart,
    periodEnd: cycle.periodEnd,
    results,
  })
}

export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
