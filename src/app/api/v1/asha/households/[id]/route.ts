// GET /api/v1/asha/households/[id] — parivaar card.
// Sirf apna parivaar; dusri ASHA ka ho to 404 (hai hi nahi jaisa).
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, notFound } from '@/lib/api'
import { parseParams, idSchema } from '@/lib/validation'
import { householdInclude, requireAshaWorker, shapeHousehold } from '../../_shared'

export const runtime = 'nodejs'

const paramsSchema = z.object({ id: idSchema })

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response

  const household = await db.ashaHousehold.findFirst({
    where: { id: parsedParams.data.id, ashaId: gate.worker.id },
    include: householdInclude,
  })
  if (!household) return notFound('Parivaar nahi mila')

  // Sadasyon ki pichli visits + khule referral bhi card par dikhein.
  const memberIds = household.members.map((m) => m.id)
  const [visits, referrals] = await Promise.all([
    db.ashaVisit.findMany({
      where: { ashaId: gate.worker.id, memberId: { in: memberIds } },
      orderBy: { recordedAt: 'desc' },
      take: 50,
    }),
    db.ashaReferral.findMany({
      where: { ashaId: gate.worker.id, memberId: { in: memberIds } },
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ])

  const shaped = shapeHousehold(household)
  return ok({ ...shaped, household: shaped, members: shaped.members, visits, referrals })
}
