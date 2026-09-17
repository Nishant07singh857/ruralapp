import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/labs — list all labs (including pending/rejected) for admin
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const url = new URL(req.url)
  const status = url.searchParams.get('status')
  const where: any = {}
  if (status) where.verificationStatus = status

  const labs = await db.lab.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { tests: true, orders: true } } },
  })
  return ok({ items: labs, total: labs.length })
}

// POST /api/v1/admin/labs — create a new lab
// Body: { name, ownerName?, address, pincode?, city?, state?, latitude?, longitude?, licenseNumber?, operatingHours?, serviceRadiusKm?, homeCollection?, rating? }
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const body = await req.json().catch(() => ({} as any))
  const name = (body.name || '').toString().trim()
  const address = (body.address || '').toString().trim()
  if (!name) return badRequest('name required')
  if (!address) return badRequest('address required')

  const lat = body.latitude != null ? parseFloat(body.latitude) : null
  const lng = body.longitude != null ? parseFloat(body.longitude) : null
  const lab = await db.lab.create({
    data: {
      name,
      ownerName: body.ownerName || null,
      address,
      pincode: body.pincode || null,
      city: body.city || null,
      state: body.state || null,
      latitude: lat != null && !Number.isNaN(lat) ? lat : null,
      longitude: lng != null && !Number.isNaN(lng) ? lng : null,
      licenseNumber: body.licenseNumber || null,
      operatingHours: body.operatingHours || null,
      serviceRadiusKm: parseInt(body.serviceRadiusKm || '15') || 15,
      homeCollection: body.homeCollection !== false,
      rating: parseFloat(body.rating || '0') || 0,
      verificationStatus: body.verificationStatus || 'PENDING',
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'LAB_CREATED',
      resourceType: 'Lab',
      resourceId: lab.id,
      metadata: JSON.stringify({ name, address }),
    },
  })

  return ok({ lab })
}
