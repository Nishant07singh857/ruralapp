import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { publicUserSelect } from '@/lib/safe-user'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  specialty: z.string().max(500).optional(),
  sort: z.enum(['rating']).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/doctors — public list of approved doctors (no contact/secret fields)
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const url = new URL(req.url)
  const specialty = url.searchParams.get('specialty')
  const where: any = { verificationStatus: 'APPROVED' }
  if (specialty) where.specialty = specialty
  // rating is the bayesian average of verified reviews; expose it as
  // rankingScore + ratingCount for listing sort/display.
  let doctors: any[]
  try {
    doctors = await dbx.doctor.findMany({
      where,
      include: { user: { select: publicUserSelect } },
      orderBy: { rating: 'desc' },
      take: 200,
    })
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    doctors = await db.doctor.findMany({
      where,
      include: { user: { select: publicUserSelect } },
      orderBy: { rating: 'desc' },
      take: 200,
    })
  }
  // Explicit public projection — never spread the doctor row (licence
  // document URL/number, verifiedBy, rejectionReason must not leak).
  const items = doctors.map((d: any) => ({
    id: d.id,
    specialty: d.specialty ?? null,
    qualification: d.qualification ?? null,
    experienceYears: d.experienceYears ?? null,
    consultationFee: d.consultationFee ?? null,
    languages: d.languages ?? null,
    rating: d.rating ?? null,
    verificationStatus: d.verificationStatus ?? 'APPROVED',
    user: d.user ?? null,
    ratingCount: d.ratingCount ?? null,
    rankingScore: d.rating ?? 0,
  }))
  if (parsedQuery.data.sort === 'rating') {
    items.sort((a: any, b: any) => b.rankingScore - a.rankingScore || (b.ratingCount ?? 0) - (a.ratingCount ?? 0))
  }
  return ok({ items, total: items.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
