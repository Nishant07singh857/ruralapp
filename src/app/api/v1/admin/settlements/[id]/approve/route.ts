import { NextRequest } from 'next/server'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { ok, badRequest, requireRole, fail } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { approveAndPaySettlement, SettlementError } from '@/lib/settlement'

export const runtime = 'nodejs'

// POST /api/v1/admin/settlements/[id]/approve — approve + attempt payout.
// Fail-closed: if RazorpayX is not configured or the pharmacy has no fund
// account, this returns 502 PAYOUT_FAILED and the settlement stays APPROVED
// (never fake-PAID). Retrying is safe (idempotent payout key).
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = parseParams(await params, z.object({ id: idSchema }))
  if (!parsed.ok) return parsed.response
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const mfaGate = adminMfaGate(session, 'approving a payout')
  if (mfaGate) return mfaGate

  try {
    const { settlement, payout } = await approveAndPaySettlement({
      settlementId: parsed.data.id,
      actorId: session.userId,
    })
    return ok({
      settlement: {
        id: settlement.id,
        status: settlement.status,
        netPayablePaise: Number(settlement.netPayablePaise),
        cycleKey: settlement.cycleKey,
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
    if (err instanceof SettlementError) {
      const status =
        err.code === 'SETTLEMENT_NOT_FOUND' ? 404 : err.code === 'PAYOUT_FAILED' ? 502 : 409
      return fail({ code: err.code, message: err.message }, status)
    }
    throw err
  }
}
