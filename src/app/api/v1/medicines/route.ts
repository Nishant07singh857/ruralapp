import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/medicines
// Query: q (search), category, prescriptionRequired (true|false), limit, page
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const q = url.searchParams.get('q')?.toLowerCase().trim() || ''
  const category = url.searchParams.get('category') || ''
  const rxReq = url.searchParams.get('prescriptionRequired')
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '50'), 200)

  const where: any = {}
  if (q) {
    where.OR = [
      { name: { contains: q } },
      { genericName: { contains: q } },
      { composition: { contains: q } },
      { manufacturer: { contains: q } },
      { category: { contains: q } },
    ]
  }
  if (category) where.category = category
  if (rxReq === 'true') where.prescriptionRequired = true
  if (rxReq === 'false') where.prescriptionRequired = false

  const medicines = await db.medicine.findMany({
    where,
    orderBy: { name: 'asc' },
    take: limit,
  })
  return ok({ items: medicines, total: medicines.length })
}
