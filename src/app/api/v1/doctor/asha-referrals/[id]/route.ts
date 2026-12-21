// PATCH /api/v1/doctor/asha-referrals/[id] — DOCTOR only.
// { status: SEEN|LAB|DISPENSED|CLOSED, note? }
// Chain sirf aage badhti hai (peeche nahi, CLOSED ke baad nahi) aur
// sirf doctor ke dabane par — koi auto/fake status nahi. Har kadam par
// timestamp + event + doctorId record hota hai, ASHA ko wahi dikhta hai.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, notFound, roleGate } from '@/lib/api'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { canTransitionReferral, nextReferralStatuses } from '@/lib/asha'
import { auditAsha, referralInclude } from '../../../asha/_shared'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const paramsSchema = z.object({ id: idSchema })
const bodySchema = z.object({
  status: z.enum(['SEEN', 'LAB', 'DISPENSED', 'CLOSED']),
  note: z.string().trim().max(500).optional(),
})

const TIMESTAMP_FIELD = {
  SEEN: 'seenAt',
  LAB: 'labAt',
  DISPENSED: 'dispensedAt',
  CLOSED: 'closedAt',
} as const

async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const gate = await roleGate(req, ['DOCTOR'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const { status, note } = parsed.data

  const referral = await db.ashaReferral.findUnique({ where: { id: parsedParams.data.id } })
  if (!referral) return notFound('Referral nahi mila')

  if (!canTransitionReferral(referral.status, status)) {
    return fail(
      {
        code: 'INVALID_TRANSITION',
        message: `Referral ${referral.status} se ${status} nahi ja sakta. Chain sirf aage badhti hai.`,
        details: { from: referral.status, to: status, allowed: nextReferralStatuses(referral.status) },
      },
      409,
    )
  }

  const now = new Date()
  const updated = await db.$transaction(async (tx) => {
    // Guard dobara transaction me: do doctor ek saath dabayein to
    // peeche wala transition na lage (status ab bhi wahi ho tabhi update).
    const res = await tx.ashaReferral.updateMany({
      where: { id: referral.id, status: referral.status },
      data: {
        status,
        doctorId: session.userId,
        ...(note ? { doctorNote: note } : {}),
        [TIMESTAMP_FIELD[status]]: now,
      },
    })
    if (res.count === 0) throw new Error('INVALID_TRANSITION')
    await tx.ashaReferralEvent.create({
      data: { referralId: referral.id, status, note: note ?? null, actorId: session.userId },
    })
    return tx.ashaReferral.findUniqueOrThrow({
      where: { id: referral.id },
      include: referralInclude,
    })
  }).catch((e: any) => {
    if (e?.message === 'INVALID_TRANSITION') return null
    throw e
  })

  if (!updated) {
    return fail(
      { code: 'INVALID_TRANSITION', message: 'Referral ki sthiti abhi badal gayi hai — dobara dekhein.' },
      409,
    )
  }

  await auditAsha(session, 'ASHA_REFERRAL_STATUS', 'AshaReferral', updated.id, {
    from: referral.status,
    to: status,
  })

  return ok({ referral: updated })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const PATCH = withApiErrorEnvelope(PATCHHandler)
