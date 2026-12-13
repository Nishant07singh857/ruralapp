import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { evaluateDeliveryVerifyTransition, evaluateVerifyTransition } from '@/lib/registration-verify'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
export const runtime = 'nodejs'
// GET: all pending registration requests. POST {kind,id,status,reason?}: verify & allow (activates login) or reject.
// Only PENDING requests may move: re-deciding an APPROVED partner would
// deactivate a live login, and an unknown id must 404, never 500.
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const [pharmacies, doctors, labs, delivery] = await Promise.all([
    db.pharmacy.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.doctor.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.lab.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.user.findMany({ where: { role: 'DELIVERY_PARTNER', active: false, deliveryPartnerProfile: { isNot: null } }, select: { id: true, email: true, phone: true, name: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
  ])
  return ok({ pharmacies, doctors, labs, delivery })
}
const schema = z.object({ kind: z.enum(['PHARMACY', 'DOCTOR', 'LAB', 'DELIVERY']), id: z.string().min(1), status: z.enum(['APPROVED', 'REJECTED']), reason: z.string().max(500).optional() })
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response
  const { kind, id, status, reason } = parsed.data
  if (status === 'REJECTED' && !reason) return badRequest('reason is required to reject')
  const approved = status === 'APPROVED'
  const decided = { verificationStatus: status, verifiedAt: approved ? new Date() : null, verifiedBy: session.userId, rejectionReason: approved ? null : reason }

  // Resolve + state-check BEFORE any write.
  let userId: string
  if (kind === 'DELIVERY') {
    const user = await db.user.findUnique({ where: { id }, select: { id: true, role: true, active: true, deliveryPartnerProfile: { select: { id: true } } } })
    const verdict = evaluateDeliveryVerifyTransition(user && { role: user.role, active: user.active, hasProfile: Boolean(user.deliveryPartnerProfile) })
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, verdict.status)
    userId = user!.id
  } else {
    const entity = kind === 'PHARMACY'
      ? await db.pharmacy.findUnique({ where: { id }, select: { userId: true, verificationStatus: true } })
      : kind === 'DOCTOR'
        ? await db.doctor.findUnique({ where: { id }, select: { userId: true, verificationStatus: true } })
        : await db.lab.findUnique({ where: { id }, select: { userId: true, verificationStatus: true } })
    const verdict = evaluateVerifyTransition(entity?.verificationStatus, status)
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, verdict.status)
    if (!entity?.userId) return fail({ code: 'REQUEST_NOT_FOUND', message: 'Registration request has no login account' }, 404)
    userId = entity.userId
  }

  await db.$transaction(async (tx) => {
    // updateMany with the PENDING guard keeps the transition atomic even if
    // two admins decide the same request at once.
    if (kind === 'PHARMACY') await tx.pharmacy.updateMany({ where: { id, verificationStatus: 'PENDING' }, data: decided })
    if (kind === 'DOCTOR') await tx.doctor.updateMany({ where: { id, verificationStatus: 'PENDING' }, data: decided })
    if (kind === 'LAB') await tx.lab.updateMany({ where: { id, verificationStatus: 'PENDING' }, data: decided })
    await tx.user.update({ where: { id: userId }, data: { active: approved } })
  })
  return ok({ status })
}
