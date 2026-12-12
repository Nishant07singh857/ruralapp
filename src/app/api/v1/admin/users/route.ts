import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { z } from 'zod'
import { parseQuery, parseBody, idSchema } from '@/lib/validation'
import { adminMfaGate } from '@/lib/admin-mfa-gate'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  role: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/users
export async function GET(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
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


const roleChangeSchema = z.object({
  userId: idSchema,
  role: z.enum(['PATIENT', 'FAMILY_MEMBER', 'DOCTOR', 'PHARMACIST', 'PHARMACY_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN', 'LAB_OPERATOR', 'SUPPORT_AGENT', 'ASHA_WORKER', 'ADMIN', 'SUPER_ADMIN']),
})

// PATCH /api/v1/admin/users — change a user's role.
// SUPER_ADMIN only + MFA step-up (privilege escalation surface). Changing a
// role revokes the target's sessions (tokenVersion++) so old-role JWTs die
// immediately; the change is audit-logged with before/after.
export async function PATCH(req: NextRequest) {
  const session = await requireRole(req, ['SUPER_ADMIN'])
  if (!session) return badRequest('Super admin access required')
  const mfaGate = adminMfaGate(session, 'changing a user role')
  if (mfaGate) return mfaGate
  const parsed = await parseBody(req, roleChangeSchema)
  if (!parsed.ok) return parsed.response
  const { userId, role } = parsed.data
  if (userId === session.userId) return badRequest('You cannot change your own role')
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
  if (!target) return badRequest('User not found')
  if (target.role === role) return ok({ userId, role, unchanged: true })
  const updated = await db.user.update({
    where: { id: userId },
    data: { role, tokenVersion: { increment: 1 } },
    select: { id: true, role: true },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'USER_ROLE_CHANGED',
      resourceType: 'User', resourceId: userId,
      metadata: JSON.stringify({ from: target.role, to: role }),
    },
  })
  return ok({ userId: updated.id, role: updated.role, sessionsRevoked: true })
}
