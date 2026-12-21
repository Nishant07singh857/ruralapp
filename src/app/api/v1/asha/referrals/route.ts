// GET  /api/v1/asha/referrals — mere bheje hue mareez, chain ke saath
// POST /api/v1/asha/referrals — doctor/PHC ko bhejo (clientId idempotent,
//      pehla event SENT). Status aage sirf doctor badha sakta hai.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, notFound } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import {
  auditAsha,
  createReferralIdempotent,
  referralBodySchema,
  referralInclude,
  requireAshaWorker,
} from '../_shared'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

async function GETHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response

  const referrals = await db.ashaReferral.findMany({
    where: { ashaId: gate.worker.id },
    include: referralInclude,
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 200,
  })

  return ok({ items: referrals, referrals })
}

async function POSTHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const parsed = await parseBody(req, referralBodySchema)
  if (!parsed.ok) return parsed.response

  try {
    const { referral, created } = await createReferralIdempotent(
      gate.worker,
      gate.session.userId,
      parsed.data,
    )
    if (created) {
      await auditAsha(gate.session, 'ASHA_REFERRAL_SENT', 'AshaReferral', referral.id, {
        memberId: referral.memberId,
        urgency: referral.urgency,
      })
    }
    return ok({ referral, created }, created ? 201 : 200)
  } catch (e: any) {
    if (e?.message === 'MEMBER_NOT_FOUND') return notFound('Sadasya nahi mila')
    if (e?.message === 'VISIT_NOT_FOUND') return notFound('Visit nahi mili')
    if (e?.message === 'CLIENT_ID_CONFLICT') {
      return fail({ code: 'CLIENT_ID_CONFLICT', message: 'Ye clientId kisi aur record par hai.' }, 409)
    }
    throw e
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
