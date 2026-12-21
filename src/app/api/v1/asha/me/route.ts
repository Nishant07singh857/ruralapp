// GET /api/v1/asha/me — ASHA home (Aaj ka din) ka data.
// { worker, counts, today, followups }
// today: sab maa + bachche (due ka simple roop) aakhri visit/nateeje ke
// saath, laal/peele upar. followups: khule referral + YELLOW/RED wale
// member jinpar nazar rakhni hai.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { requireAshaWorker } from '../_shared'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const RESULT_RANK: Record<string, number> = { RED: 0, YELLOW: 1, GREEN: 2 }

async function GETHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const { worker } = gate

  const [households, members, openReferrals] = await Promise.all([
    db.ashaHousehold.count({ where: { ashaId: worker.id } }),
    db.ashaMember.findMany({
      where: { household: { ashaId: worker.id } },
      include: {
        household: { select: { id: true, headName: true, village: true, landmark: true } },
        visits: { orderBy: { recordedAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
    }),
    db.ashaReferral.findMany({
      where: { ashaId: worker.id, status: { not: 'CLOSED' } },
      include: {
        member: { select: { id: true, name: true, kind: true } },
      },
      orderBy: [{ urgency: 'asc' }, { createdAt: 'asc' }],
    }),
  ])

  const mothers = members.filter((m) => m.kind === 'MOTHER')
  const children = members.filter((m) => m.kind === 'CHILD')
  const redOpen = openReferrals.filter((r) => r.urgency === 'RED').length

  const today = [...mothers, ...children]
    .map((m) => {
      const last = m.visits[0] ?? null
      // Khula referral ho to wahi sabse badi sthiti hai: laal referral
      // band hue bina baad ki peeli visit card ko peela nahi karegi.
      const openUrgency = openReferrals
        .filter((r) => r.member.id === m.id)
        .sort((a, b) => (RESULT_RANK[a.urgency] ?? 3) - (RESULT_RANK[b.urgency] ?? 3))[0]?.urgency
      const effectiveResult =
        openUrgency && (RESULT_RANK[openUrgency] ?? 3) < (RESULT_RANK[last?.result ?? ''] ?? 3)
          ? openUrgency
          : (last?.result ?? null)
      return {
        memberId: m.id,
        name: m.name,
        kind: m.kind,
        householdId: m.household.id,
        headName: m.household.headName,
        householdHead: m.household.headName,
        village: m.household.village ?? worker.village,
        landmark: m.household.landmark,
        pregnancyWeek: m.pregnancyWeek,
        edd: m.edd,
        dob: m.dob,
        highRisk: Array.isArray(m.highRisk) && m.highRisk.length ? m.highRisk : null,
        lastVisitAt: last?.recordedAt ?? null,
        lastResult: effectiveResult,
        lastVisitType: last?.visitType ?? null,
      }
    })
    .sort((a, b) => {
      const rank = (RESULT_RANK[a.lastResult ?? ''] ?? 3) - (RESULT_RANK[b.lastResult ?? ''] ?? 3)
      if (rank !== 0) return rank
      // Bina visit wale pehle (unka number aana chahiye), phir purani visit.
      const at = a.lastVisitAt ? new Date(a.lastVisitAt).getTime() : 0
      const bt = b.lastVisitAt ? new Date(b.lastVisitAt).getTime() : 0
      return at - bt
    })

  const followups = [
    ...openReferrals.map((r) => ({
      type: 'REFERRAL' as const,
      referralId: r.id,
      memberId: r.member.id,
      memberName: r.member.name,
      name: r.member.name,
      kind: r.member.kind,
      urgency: r.urgency,
      status: r.status,
      reason: r.reason,
      since: r.createdAt,
    })),
    ...today
      .filter((t) => t.lastResult === 'RED' || t.lastResult === 'YELLOW')
      .map((t) => ({
        type: 'VISIT_RESULT' as const,
        referralId: null,
        memberId: t.memberId,
        memberName: t.name,
        name: t.name,
        kind: t.kind,
        urgency: t.lastResult,
        status: null,
        reason: null,
        since: t.lastVisitAt,
      })),
  ]

  return ok({
    worker: {
      id: worker.id,
      userId: worker.userId,
      village: worker.village,
      block: worker.block,
      district: worker.district,
      state: worker.state,
      language: worker.language,
      active: worker.active,
    },
    counts: {
      households,
      mothers: mothers.length,
      children: children.length,
      redOpen,
      pendingReferrals: openReferrals.length,
    },
    today,
    followups,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
