import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/prescriptions/[id]
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const prescription = await db.prescription.findUnique({
    where: { id },
    include: { items: true, patient: true, doctor: true },
  })
  if (!prescription) return notFound('Prescription not found')
  return ok({ prescription })
}

// PATCH /api/v1/prescriptions/[id] — verify/reject (pharmacist/admin/doctor)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PHARMACIST', 'PHARMACY_ADMIN', 'ADMIN', 'DOCTOR'])
  if (!session) return badRequest('Only pharmacists/admins can verify prescriptions')

  const body = await req.json().catch(() => ({} as any))
  const status = body.status === 'REJECTED' ? 'REJECTED' : 'VERIFIED'

  const updated = await db.prescription.update({
    where: { id },
    data: {
      status,
      verifiedAt: new Date(),
      verifiedBy: session.userId,
      notes: body.notes ?? undefined,
    },
    include: { items: true, patient: true },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: status === 'VERIFIED' ? 'PRESCRIPTION_VERIFIED' : 'PRESCRIPTION_REJECTED',
      resourceType: 'Prescription',
      resourceId: id,
      metadata: JSON.stringify({ patientId: updated.patientId }),
    },
  })

  return ok({ prescription: updated })
}
