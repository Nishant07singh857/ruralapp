import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/users
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const url = new URL(req.url)
  const role = url.searchParams.get('role')
  const where: any = {}
  if (role) where.role = role
  const users = await db.user.findMany({
    where,
    include: { patient: true, doctor: true, pharmacy: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  // Strip sensitive fields before sending to client
  const safeUsers = users.map(({ passwordHash, otpHash, passwordResetToken, fcmToken, ...u }: any) => u)
  return ok({ items: safeUsers, total: safeUsers.length })
}
