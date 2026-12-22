import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { getPharmacyEarnings, weeklyCycleFor } from '@/lib/settlement'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// GET /api/v1/pharmacy/earnings — the caller's OWN pharmacy earnings from
// the real settlement/payout ledger. Ownership is resolved server-side
// from the session (owner or PharmacyMember); a pharmacyId query param is
// deliberately NOT accepted, so one pharmacy cannot read another's money.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session

  let pharmacyId = session.pharmacyId ?? null
  if (!pharmacyId) {
    const owned = await db.pharmacy.findUnique({
      where: { userId: session.userId },
      select: { id: true },
    })
    pharmacyId = owned?.id ?? null
  }
  if (!pharmacyId) {
    const member = await db.pharmacyMember.findFirst({
      where: { userId: session.userId },
      select: { pharmacyId: true },
    })
    pharmacyId = member?.pharmacyId ?? null
  }
  if (!pharmacyId) return forbidden('Pharmacy profile not found')

  // Defence in depth: even with a pharmacyId in the JWT, confirm the user
  // still owns / belongs to that pharmacy before exposing its earnings.
  const [owned, member] = await Promise.all([
    db.pharmacy.findFirst({
      where: { id: pharmacyId, userId: session.userId },
      select: { id: true },
    }),
    db.pharmacyMember.findFirst({
      where: { pharmacyId, userId: session.userId },
      select: { id: true },
    }),
  ])
  if (!owned && !member) return forbidden('Pharmacy profile not found')

  const earnings = await getPharmacyEarnings(pharmacyId)
  return ok({
    pharmacyId,
    nextCycleEnd: weeklyCycleFor(new Date()).periodEnd,
    payableBalancePaise: Number(earnings.payableBalancePaise),
    paidOutPaise: Number(earnings.paidOutPaise),
    lifetimeGrossPaise: Number(earnings.lifetimeGrossPaise),
    lifetimeCommissionPaise: Number(earnings.lifetimeCommissionPaise),
    lifetimeNetPayablePaise: Number(earnings.lifetimeNetPayablePaise),
    unsettled: {
      orderCount: earnings.unsettled.orderCount,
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
      orderCount: s.orderCount,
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
    invoices: earnings.invoices.map((inv: any) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      status: inv.status,
      issuedAt: inv.issuedAt,
      subtotalPaise: Number(inv.subtotalPaise),
      cgstPaise: Number(inv.cgstPaise),
      sgstPaise: Number(inv.sgstPaise),
      igstPaise: Number(inv.igstPaise),
      totalPaise: Number(inv.totalPaise),
    })),
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
