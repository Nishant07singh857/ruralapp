import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/prescriptions — list patient's prescriptions
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  let where: any = {}
  if (session.role === 'PATIENT' && session.patientId) {
    where.patientId = session.patientId
  } else if (session.role === 'DOCTOR' && session.doctorId) {
    where.doctorId = session.doctorId
  }

  const prescriptions = await db.prescription.findMany({
    where,
    include: { items: true, patient: true, doctor: true },
    orderBy: { createdAt: 'desc' },
  })
  return ok({ items: prescriptions, total: prescriptions.length })
}

// POST /api/v1/prescriptions — upload a prescription (URL) or attach a doctor's digital one
// Body: { doctorName?, doctorId?, documentUrl?, notes?, issuedAt?, items?: [...] }
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  if (session.role === 'PATIENT') {
    if (!session.patientId) return badRequest('Patient profile not found')
    if (!body.documentUrl && !body.items) return badRequest('documentUrl or items required')
  }

  let patientId = body.patientId
  if (session.role === 'PATIENT') patientId = session.patientId
  if (!patientId) return badRequest('patientId required')

  const prescription = await db.prescription.create({
    data: {
      patientId,
      doctorId: session.role === 'DOCTOR' ? session.doctorId : body.doctorId,
      doctorName: body.doctorName || null,
      status: session.role === 'DOCTOR' ? 'VERIFIED' : 'UPLOADED',
      documentUrl: body.documentUrl || null,
      notes: body.notes || null,
      issuedAt: body.issuedAt ? new Date(body.issuedAt) : session.role === 'DOCTOR' ? new Date() : null,
      verifiedAt: session.role === 'DOCTOR' ? new Date() : null,
      verifiedBy: session.role === 'DOCTOR' ? session.userId : null,
      items: {
        create:
          Array.isArray(body.items) && body.items.length > 0
            ? body.items.map((it: any) => ({
                medicineName: it.medicineName || '',
                strength: it.strength || null,
                dosage: it.dosage || null,
                frequency: it.frequency || null,
                duration: it.duration || null,
                quantity: it.quantity || null,
                instructions: it.instructions || null,
              }))
            : [],
      },
    },
    include: { items: true, patient: true },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'PRESCRIPTION_CREATED',
      resourceType: 'Prescription',
      resourceId: prescription.id,
      metadata: JSON.stringify({ patientId }),
    },
  })

  return ok({ prescription })
}
