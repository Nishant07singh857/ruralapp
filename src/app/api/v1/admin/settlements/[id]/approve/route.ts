import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { ok, fail, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { approveAndPaySettlement, SettlementError } from '@/lib/settlement'
import {
  CONFIRM_PHRASES, validateSensitiveAction, makerCheckerVerdict,
  idempotencyMetadataNeedle,
} from '@/lib/admin-sensitive-action'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const bodySchema = z.object({
  confirmText: z.string().max(64).optional(),
  reason: z.string().max(500).optional(),
  idempotencyKey: z.string().max(128).optional(),
})

// POST /api/v1/admin/settlements/[id]/approve — approve + attempt payout.
// Sensitive money action (HIGH 21): MFA step-up + typed confirmation
// ("APPROVE PAYOUT") + audit-logged reason + idempotency key (claimed in
// the audit log before money moves; same key never pays twice — a failed
// payout is retried with a NEW key) + maker-checker vs generatedBy when
// a second active admin exists (single-admin residual is audited and
// returned, never hidden). Fail-closed payout semantics unchanged:
// provider/fund-account failure => 502, settlement stays APPROVED.
async function POSTHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = parseParams(await params, z.object({ id: idSchema }))
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'approving a payout')
  if (mfaGate) return mfaGate
  const parsedBody = await parseBody(req, bodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const sensitive = validateSensitiveAction(parsedBody.data, CONFIRM_PHRASES.payoutApprove)
  if (!sensitive.ok) {
    return fail(
      { code: sensitive.code, message: sensitive.message, details: { expectedConfirmText: sensitive.expectedConfirmText } },
      400,
    )
  }

  const settlement = await db.settlement.findUnique({
    where: { id: parsed.data.id },
    select: { id: true, status: true, generatedBy: true, netPayablePaise: true },
  })
  if (!settlement) return fail({ code: 'SETTLEMENT_NOT_FOUND', message: 'Settlement not found' }, 404)

  // Idempotent replay: this key already claimed an attempt for this
  // settlement — return current state, never attempt payout again.
  const priorClaim = await db.auditLog.findFirst({
    where: {
      action: 'SETTLEMENT_PAYOUT_APPROVE_INTENT', resourceType: 'Settlement',
      resourceId: settlement.id,
      metadata: { contains: idempotencyMetadataNeedle(sensitive.idempotencyKey) },
    },
    select: { id: true },
  })
  if (priorClaim) {
    const payout = await db.payout.findUnique({ where: { settlementId: settlement.id } })
    return ok({
      idempotentReplay: true,
      settlement: { id: settlement.id, status: settlement.status, netPayablePaise: Number(settlement.netPayablePaise) },
      payout: payout
        ? { id: payout.id, status: payout.status, amountPaise: Number(payout.amountPaise), providerRef: payout.providerRef ?? null, paidAt: payout.paidAt ?? null }
        : null,
    })
  }

  const eligibleCheckers = await db.user.count({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, active: true, id: { not: session.userId } },
  })
  const mc = makerCheckerVerdict({
    actorId: session.userId, makerId: settlement.generatedBy, eligibleCheckerCount: eligibleCheckers,
  })
  if (!mc.ok) return fail({ code: mc.code, message: mc.message }, 403)

  // Claim the idempotency key + record reason/maker-checker BEFORE money.
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: 'SETTLEMENT_PAYOUT_APPROVE_INTENT',
      resourceType: 'Settlement', resourceId: settlement.id,
      metadata: JSON.stringify({
        reason: sensitive.reason, idempotencyKey: sensitive.idempotencyKey,
        makerChecker: mc.makerChecker, singleAdminResidual: mc.singleAdminResidual,
        netPayablePaise: settlement.netPayablePaise.toString(),
      }),
    },
  })

  try {
    const { settlement: done, payout } = await approveAndPaySettlement({
      settlementId: parsed.data.id,
      actorId: session.userId,
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId, actorRole: session.role,
        action: 'SETTLEMENT_PAYOUT_APPROVED',
        resourceType: 'Settlement', resourceId: settlement.id,
        metadata: JSON.stringify({
          reason: sensitive.reason, idempotencyKey: sensitive.idempotencyKey,
          settlementStatus: done.status, payoutStatus: payout?.status ?? null,
        }),
      },
    }).catch(() => undefined)
    return ok({
      makerChecker: mc.makerChecker, singleAdminResidual: mc.singleAdminResidual,
      settlement: {
        id: done.id, status: done.status,
        netPayablePaise: Number(done.netPayablePaise), cycleKey: done.cycleKey,
      },
      payout: payout
        ? {
            id: payout.id, status: payout.status,
            amountPaise: Number(payout.amountPaise),
            providerRef: payout.providerRef ?? null, paidAt: payout.paidAt ?? null,
          }
        : null,
    })
  } catch (err: any) {
    if (err instanceof SettlementError) {
      await db.auditLog.create({
        data: {
          actorId: session.userId, actorRole: session.role,
          action: 'SETTLEMENT_PAYOUT_APPROVE_FAILED',
          resourceType: 'Settlement', resourceId: settlement.id,
          metadata: JSON.stringify({
            reason: sensitive.reason, idempotencyKey: sensitive.idempotencyKey, code: err.code,
          }),
        },
      }).catch(() => undefined)
      const status =
        err.code === 'SETTLEMENT_NOT_FOUND' ? 404 : err.code === 'PAYOUT_FAILED' ? 502 : 409
      // PAYOUT_FAILED's message can carry raw provider text; other
      // SettlementError messages are designed in lib/settlement.ts.
      const message =
        err.code === 'PAYOUT_FAILED'
          ? 'Payout failed at the payment provider. The ledger debit was reversed; check the payout record before retrying.'
          : err.message
      return fail({ code: err.code, message }, status)
    }
    throw err
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
