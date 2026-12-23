import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { ok, fail, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import {
  approveAndPayPartnerSettlement,
  PartnerSettlementError,
} from '@/lib/partner-settlement'
import {
  CONFIRM_PHRASES,
  validateSensitiveAction,
  makerCheckerVerdict,
  idempotencyMetadataNeedle,
} from '@/lib/admin-sensitive-action'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const bodySchema = z.object({
  confirmText: z.string().max(64).optional(),
  reason: z.string().max(500).optional(),
  idempotencyKey: z.string().max(128).optional(),
})

// POST /api/v1/admin/partner-settlements/[id]/approve — approve +
// attempt RazorpayX payout for a doctor/lab settlement. Same sensitive
// money controls as pharmacy payout approve: MFA step-up, typed
// "APPROVE PAYOUT", audit-claimed idempotency key, maker-checker vs
// generatedBy. Fail-closed: no fund account/provider => 502, settlement
// stays APPROVED, ledger debit reversed.
async function POSTHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = parseParams(await params, z.object({ id: idSchema }))
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'approving a partner payout')
  if (mfaGate) return mfaGate
  const parsedBody = await parseBody(req, bodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const sensitive = validateSensitiveAction(parsedBody.data, CONFIRM_PHRASES.payoutApprove)
  if (!sensitive.ok) {
    return fail(
      {
        code: sensitive.code,
        message: sensitive.message,
        details: { expectedConfirmText: sensitive.expectedConfirmText },
      },
      400,
    )
  }

  const prisma = db as any
  const settlement = await prisma.partnerSettlement.findUnique({
    where: { id: parsed.data.id },
    select: {
      id: true,
      status: true,
      generatedBy: true,
      netPayablePaise: true,
      partnerType: true,
      doctorId: true,
      labId: true,
    },
  })
  if (!settlement) {
    return fail({ code: 'SETTLEMENT_NOT_FOUND', message: 'Partner settlement not found' }, 404)
  }

  const priorClaim = await db.auditLog.findFirst({
    where: {
      action: 'PARTNER_SETTLEMENT_PAYOUT_APPROVE_INTENT',
      resourceType: 'PartnerSettlement',
      resourceId: settlement.id,
      metadata: { contains: idempotencyMetadataNeedle(sensitive.idempotencyKey) },
    },
    select: { id: true },
  })
  if (priorClaim) {
    const payout = await prisma.partnerPayout.findUnique({
      where: { settlementId: settlement.id },
    })
    return ok({
      idempotentReplay: true,
      settlement: {
        id: settlement.id,
        status: settlement.status,
        partnerType: settlement.partnerType,
        netPayablePaise: Number(settlement.netPayablePaise),
      },
      payout: payout
        ? {
            id: payout.id,
            status: payout.status,
            amountPaise: Number(payout.amountPaise),
            providerRef: payout.providerRef ?? null,
            paidAt: payout.paidAt ?? null,
          }
        : null,
    })
  }

  const eligibleCheckers = await db.user.count({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, active: true, id: { not: session.userId } },
  })
  const mc = makerCheckerVerdict({
    actorId: session.userId,
    makerId: settlement.generatedBy,
    eligibleCheckerCount: eligibleCheckers,
  })
  if (!mc.ok) return fail({ code: mc.code, message: mc.message }, 403)

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'PARTNER_SETTLEMENT_PAYOUT_APPROVE_INTENT',
      resourceType: 'PartnerSettlement',
      resourceId: settlement.id,
      metadata: JSON.stringify({
        reason: sensitive.reason,
        idempotencyKey: sensitive.idempotencyKey,
        makerChecker: mc.makerChecker,
        singleAdminResidual: mc.singleAdminResidual,
        partnerType: settlement.partnerType,
        partnerId: settlement.doctorId ?? settlement.labId,
        netPayablePaise: settlement.netPayablePaise.toString(),
      }),
    },
  })

  try {
    const { settlement: done, payout } = await approveAndPayPartnerSettlement({
      settlementId: parsed.data.id,
      actorId: session.userId,
    })
    await db.auditLog
      .create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'PARTNER_SETTLEMENT_PAYOUT_APPROVED',
          resourceType: 'PartnerSettlement',
          resourceId: settlement.id,
          metadata: JSON.stringify({
            reason: sensitive.reason,
            idempotencyKey: sensitive.idempotencyKey,
            settlementStatus: done.status,
            payoutStatus: payout?.status ?? null,
          }),
        },
      })
      .catch(() => undefined)
    return ok({
      makerChecker: mc.makerChecker,
      singleAdminResidual: mc.singleAdminResidual,
      settlement: {
        id: done.id,
        status: done.status,
        partnerType: done.partnerType,
        netPayablePaise: Number(done.netPayablePaise),
        cycleKey: done.cycleKey,
      },
      payout: payout
        ? {
            id: payout.id,
            status: payout.status,
            amountPaise: Number(payout.amountPaise),
            providerRef: payout.providerRef ?? null,
            paidAt: payout.paidAt ?? null,
          }
        : null,
    })
  } catch (err: any) {
    if (err instanceof PartnerSettlementError) {
      await db.auditLog
        .create({
          data: {
            actorId: session.userId,
            actorRole: session.role,
            action: 'PARTNER_SETTLEMENT_PAYOUT_APPROVE_FAILED',
            resourceType: 'PartnerSettlement',
            resourceId: settlement.id,
            metadata: JSON.stringify({
              reason: sensitive.reason,
              idempotencyKey: sensitive.idempotencyKey,
              code: err.code,
            }),
          },
        })
        .catch(() => undefined)
      const status =
        err.code === 'SETTLEMENT_NOT_FOUND' ? 404 : err.code === 'PAYOUT_FAILED' ? 502 : 409
      const message =
        err.code === 'PAYOUT_FAILED'
          ? 'Payout failed or the partner has no payout account on file. The ledger debit was reversed; check the payout record before retrying.'
          : err.message
      return fail({ code: err.code, message }, status)
    }
    throw err
  }
}

export const POST = withApiErrorEnvelope(POSTHandler)
