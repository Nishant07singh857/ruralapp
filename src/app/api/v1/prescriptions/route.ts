import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/prescriptions â€” list patient's prescriptions
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  let where: any = {}
  if (session.role === ROLES.PATIENT && session.patientId) {
    where.patientId = session.patientId
  } else if (session.role === ROLES.DOCTOR && session.doctorId) {
    where.doctorId = session.doctorId
  }

  const prescriptions = await db.prescription.findMany({
    where,
    include: { items: true, patient: true, doctor: true },
    orderBy: { createdAt: 'desc' },
  })
  return ok({ items: prescriptions, total: prescriptions.length })
}

// POST /api/v1/prescriptions â€” upload a prescription (URL) or attach a doctor's digital one
// Body: { doctorName?, doctorId?, documentUrl?, notes?, issuedAt?, items?: [...] }
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  if (session.role === ROLES.PATIENT) {
    if (!session.patientId) return badRequest('Patient profile not found')
    if (!body.documentUrl && !body.items) return badRequest('documentUrl or items required')
  }

  let patientId = body.patientId
  if (session.role === ROLES.PATIENT) patientId = session.patientId
  if (!patientId) return badRequest('patientId required')

      let tokenNumber = null
    if (body.routedPharmacyId) {
      // Calculate Daily Token Number
      const startOfDay = new Date()
      startOfDay.setHours(0, 0, 0, 0)
      
      const todayCount = await db.prescription.count({
        where: {
          doctorId: session.role === ROLES.DOCTOR ? session.doctorId : body.doctorId,
          pharmacyId: body.routedPharmacyId,
          createdAt: { gte: startOfDay }
        }
      })
      tokenNumber = (todayCount + 1).toString()
    }

    const prescription = await db.prescription.create({
      data: {
        patientId,
        doctorId: session.role === ROLES.DOCTOR ? session.doctorId : body.doctorId,
        doctorName: body.doctorName || null,
        status: session.role === ROLES.DOCTOR ? 'VERIFIED' : 'UPLOADED',
        documentUrl: body.documentUrl || null,
        notes: body.notes || null,
        issuedAt: body.issuedAt ? new Date(body.issuedAt) : null,
        verifiedBy: session.role === ROLES.DOCTOR ? session.userId : null,
        verifiedAt: session.role === ROLES.DOCTOR ? new Date() : null,
        pharmacyId: body.routedPharmacyId || null,
        tokenNumber: tokenNumber,
        discountAmount: Number(body.discountAmount) || 0,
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

  // Enterprise: Create initial PrescriptionVersion
  await db.prescriptionVersion.create({
    data: {
      prescriptionId: prescription.id,
      versionNumber: 1,
      issuedAt: prescription.issuedAt,
      notes: prescription.notes,
      createdBy: session.userId,
    }
  })

  // Enterprise: Create DomainEvent
  await db.domainEvent.create({
    data: {
      eventType: 'PRESCRIPTION_CREATED',
      aggregateType: 'Prescription',
      aggregateId: prescription.id,
      payload: JSON.stringify({ patientId, itemsCount: prescription.items.length }),
      actorId: session.userId,
    }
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




