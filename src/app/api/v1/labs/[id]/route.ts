import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound } from '@/lib/api'
import { labPublicSelect, licenceBlockReason } from '@/lib/licence'
import { nablBadge } from '@/lib/lab'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/labs/[id] — lab detail + tests
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const row = await db.lab.findUnique({
    where: { id },
    select: { ...labPublicSelect, licenceExpiryDate: true },
  })
  // Public detail only for tradeable labs (approved + licence unexpired);
  // unverified/expired labs are not bookable and are not presented as such.
  if (!row || licenceBlockReason(row, 'Lab') !== null) return notFound('Lab not found')
  const { licenceExpiryDate: _expiry, ...lab } = row

  const tests = await db.labTest.findMany({
    where: { labId: id, active: true },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  })

  return ok({ lab: { ...lab, nabl: nablBadge(lab as never) }, tests })
}
