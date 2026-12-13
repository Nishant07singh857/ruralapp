import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
export const runtime = 'nodejs'
// GET: all pending registration requests. POST {kind,id,status,reason?}: verify & allow (activates login) or reject.
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const [pharmacies, doctors, labs, delivery] = await Promise.all([
    db.pharmacy.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.doctor.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.lab.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.user.findMany({ where: { role: 'DELIVERY_PARTNER', active: false }, select: { id: true, email: true, phone: true, name: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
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
  await db.$transaction(async (tx) => {
    let userId: string | null = null
    if (kind === 'PHARMACY') { const e = await tx.pharmacy.update({ where: { id }, data: { verificationStatus: status, verifiedAt: approved ? new Date() : null, verifiedBy: session.userId } }); userId = e.userId }
    if (kind === 'DOCTOR') { const e = await tx.doctor.update({ where: { id }, data: { verificationStatus: status, verifiedAt: approved ? new Date() : null, verifiedBy: session.userId, rejectionReason: approved ? null : reason } }); userId = e.userId }
    if (kind === 'LAB') { const e = await tx.lab.update({ where: { id }, data: { verificationStatus: status, verifiedAt: approved ? new Date() : null, verifiedBy: session.userId } }); userId = e.userId }
    if (kind === 'DELIVERY') userId = id
    if (userId) await tx.user.update({ where: { id: userId }, data: { active: approved } })
  })
  return ok({ status })
}
