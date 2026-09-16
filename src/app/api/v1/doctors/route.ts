import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/doctors — list
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const specialty = url.searchParams.get('specialty')
  const where: any = { verificationStatus: 'APPROVED' }
  if (specialty) where.specialty = specialty
  const doctors = await db.doctor.findMany({
    where,
    include: { user: true },
    orderBy: { rating: 'desc' },
  })
  return ok({ items: doctors, total: doctors.length })
}
