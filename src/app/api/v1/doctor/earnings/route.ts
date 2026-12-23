import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { weeklyCycleFor } from '@/lib/settlement'
import { getPartnerEarnings } from '@/lib/partner-settlement'
import { getPayoutOnboardingStatus } from '@/lib/payout-onboarding'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// GET /api/v1/doctor/earnings — the caller's OWN doctor settlement /
// payout ledger (audit D-20). Ownership resolved server-side from the
// session user; no doctorId param is accepted. Only platform-collected
// (paymentStatus=PAID) consult fees settle — unsettled shows that basis.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['DOCTOR'])
  if (!gate.session) return gate.response
  const session = gate.session

  const doctor = await db.doctor.findUnique({
    where: { userId: session.userId },
    select: { id: true },
  })
  if (!doctor) return forbidden('Doctor profile not found')

  const [earnings, payoutAccount] = await Promise.all([
    getPartnerEarnings('DOCTOR', doctor.id),
    getPayoutOnboardingStatus(db as any, 'DOCTOR', doctor.id),
  ])
  return ok({
    doctorId: doctor.id,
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
