// GET /api/v1/doctor/asha-referrals — DOCTOR only.
// ASHA ke bheje case ki queue: member naam, gaon, signs, visit ka BP.
// Khule case pehle (RED upar), band case baad me. ?status= se filter.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'
import { referralInclude } from '../../asha/_shared'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { REFERRAL_STATUSES } from '@/lib/asha'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const querySchema = z.object({
  status: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.enum(REFERRAL_STATUSES))
    .optional(),
})

export const runtime = 'nodejs'

async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['DOCTOR'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedQuery = parseQuery(req, querySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const status = parsedQuery.data.status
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

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
