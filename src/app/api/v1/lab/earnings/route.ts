import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { weeklyCycleFor } from '@/lib/settlement'
import { getPartnerEarnings } from '@/lib/partner-settlement'
import { getPayoutOnboardingStatus } from '@/lib/payout-onboarding'
import { resolveStaffLab } from '@/lib/lab-server'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// GET /api/v1/lab/earnings — the caller's OWN lab settlement / payout
// ledger (audit D-20/D-23: lab had no earnings view at all). Lab is
// resolved server-side (resolveStaffLab); only LAB_ADMIN sees money —
// operators run samples, they do not see the lab's payouts. Only
// platform-collected (paymentStatus=PAID) lab orders settle.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['LAB_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const lab = await resolveStaffLab(session)
  if (!lab) return forbidden('Lab profile not found')

  const [earnings, payoutAccount] = await Promise.all([
    getPartnerEarnings('LAB', lab.id),
    getPayoutOnboardingStatus(db as any, 'LAB', lab.id),
  ])
  return ok({
    labId: lab.id,
    nextCycleEnd: weeklyCycleFor(new Date()).periodEnd,
    payoutAccount,
    payableBalancePaise: Number(earnings.payableBalancePaise),
    paidOutPaise: Number(earnings.paidOutPaise),
    lifetimeGrossPaise: Number(earnings.lifetimeGrossPaise),
    lifetimeCommissionPaise: Number(earnings.lifetimeCommissionPaise),
    lifetimeNetPayablePaise: Number(earnings.lifetimeNetPayablePaise),
    unsettled: {
      itemCount: earnings.unsettled.itemCount,
      grossPaise: Number(earnings.unsettled.grossPaise),
      estimatedCommissionPaise: Number(earnings.unsettled.estimatedCommissionPaise),
      estimatedNetPayablePaise: Number(earnings.unsettled.estimatedNetPayablePaise),
    },
    settlements: earnings.settlements.map((s: any) => ({
      id: s.id,
      cycleKey: s.cycleKey,
      periodStart: s.periodStart,
      periodEnd: s.periodEnd,
      status: s.status,
      itemCount: s.itemCount,
      grossPaise: Number(s.grossPaise),
      commissionPaise: Number(s.commissionPaise),
      gstOnCommissionPaise: Number(s.gstOnCommissionPaise),
      tdsPaise: Number(s.tdsPaise),
      netPayablePaise: Number(s.netPayablePaise),
    })),
    payouts: earnings.payouts.map((p: any) => ({
      id: p.id,
      settlementId: p.settlementId,
      status: p.status,
      amountPaise: Number(p.amountPaise),
      providerRef: p.providerRef ?? null,
      failureReason: p.failureReason ?? null,
      paidAt: p.paidAt ?? null,
      createdAt: p.createdAt,
    })),
  })
}

export const GET = withApiErrorEnvelope(GETHandler)
