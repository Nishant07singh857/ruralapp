// GET /api/v1/doctor/asha-referrals — DOCTOR only.
// ASHA ke bheje case ki queue: member naam, gaon, signs, visit ka BP.
// Khule case pehle (RED upar), band case baad me. ?status= se filter.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden } from '@/lib/api'
import { requireRole } from '@/lib/api'
import { referralInclude } from '../../asha/_shared'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['DOCTOR'])
  if (!session) return forbidden('Ye queue doctor ke liye hai')

  const status = new URL(req.url).searchParams.get('status')?.trim().toUpperCase()
  const referrals = await db.ashaReferral.findMany({
    where: status ? { status } : undefined,
    include: {
      ...referralInclude,
      asha: { select: { id: true, village: true, block: true, district: true, language: true } },
    },
    orderBy: [{ createdAt: 'desc' }],
    take: 200,
  })

  const rank = (r: (typeof referrals)[number]) =>
    r.status === 'CLOSED' ? 2 : r.urgency === 'RED' ? 0 : 1
  referrals.sort((a, b) => rank(a) - rank(b) || b.createdAt.getTime() - a.createdAt.getTime())

  return ok({ items: referrals, referrals })
}
