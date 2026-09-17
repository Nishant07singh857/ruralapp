import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// POST /api/v1/admin/labs/[id]/verify
// Body: { status: 'APPROVED'|'REJECTED', notes? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const body = await req.json().catch(() => ({} as any))
  const status = body.status === 'REJECTED' ? 'REJECTED' : 'APPROVED'

  const lab = await db.lab.findUnique({ where: { id } })
  if (!lab) return notFound('Lab not found')

  const updated = await db.lab.update({
    where: { id },
    data: {
      verificationStatus: status,
      verifiedAt: status === 'APPROVED' ? new Date() : null,
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: status === 'APPROVED' ? 'LAB_APPROVED' : 'LAB_REJECTED',
      resourceType: 'Lab',
      resourceId: id,
      metadata: JSON.stringify({ name: lab.name, status }),
    },
  })

  return ok({ lab: updated })
}
