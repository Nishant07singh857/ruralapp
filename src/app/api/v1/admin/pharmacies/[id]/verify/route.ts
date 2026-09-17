import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

// POST /api/v1/admin/pharmacies/[id]/verify
// Body: { status: 'APPROVED'|'REJECTED', notes? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const body = await req.json().catch(() => ({} as any))
  const status = body.status === 'REJECTED' ? 'REJECTED' : 'APPROVED'

  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')

  const updated = await db.pharmacy.update({
    where: { id },
    data: { verificationStatus: status, verifiedAt: status === 'APPROVED' ? new Date() : null },
  })

  // Notify pharmacy owner
  if (pharmacy.userId) {
    await db.notification.create({
      data: {
        userId: pharmacy.userId,
        type: 'PHARMACY_VERIFIED',
        title: status === 'APPROVED' ? 'Pharmacy Approved' : 'Pharmacy Rejected',
        message: `Your pharmacy "${pharmacy.name}" verification is ${status}.`,
        data: JSON.stringify({ pharmacyId: id, status }),
      },
    })
    await relay({ channel: channels.user(pharmacy.userId), event: events.NOTIFICATION, payload: { type: 'PHARMACY_VERIFIED', message: `Pharmacy ${status}` } })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: status === 'APPROVED' ? 'PHARMACY_APPROVED' : 'PHARMACY_REJECTED',
      resourceType: 'Pharmacy',
      resourceId: id,
      metadata: JSON.stringify({ name: pharmacy.name }),
    },
  })

  return ok({ pharmacy: updated })
}
