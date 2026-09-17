import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/pharmacies — list pharmacies (incl. pending)
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const url = new URL(req.url)
  const status = url.searchParams.get('status')
  const where: any = {}
  if (status) where.verificationStatus = status
  const pharmacies = await db.pharmacy.findMany({ where, include: { user: true }, orderBy: { createdAt: 'desc' } })
  return ok({ items: pharmacies, total: pharmacies.length })
}
