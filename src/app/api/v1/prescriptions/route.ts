import { NextRequest } from 'next/server'
import { toPaise } from '@/lib/money'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, forbidden, notFound, requireRole } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { ROLES } from '@/lib/constants';
import { z } from 'zod'
import { parseBody, arraySchema, idSchema, longTextSchema, numericSchema, paiseSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  documentUrl: documentUrlSchema.nullable().optional(),
  items: arraySchema.nullable().optional(),
  patientId: z.union([z.literal(''), idSchema]).nullable().optional(),
  doctorId: z.union([z.literal(''), idSchema]).nullable().optional(),
  routedPharmacyId: z.union([z.literal(''), idSchema]).nullable().optional(),
  doctorName: shortTextSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  issuedAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
  discountAmountPaise: paiseSchema.nullable().optional(),
  discountAmount: numericSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/prescriptions â€” list patient's prescriptions
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return unauthorized('Authentication required')

  // Fail closed: missing profile id => 403, never the full table.
  const where: any = {}
  if (session.role === ROLES.PATIENT) {
    const patientId = session.patientId
      || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    if (!patientId) return forbidden('Patient profile not found')
    where.patientId = patientId
  } else if (session.role === ROLES.DOCTOR) {
    const doctorId = session.doctorId
      || (await db.doctor.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    if (!doctorId) return forbidden('Doctor profile not found')
    where.doctorId = doctorId
  }
  // ADMIN / SUPER_ADMIN: unscoped

  const prescriptions = await db.prescription.findMany({
    where,
    include: {
      items: true,
      patient: { include: { user: { select: safeUserSelect } } },
      doctor: { include: { user: { select: safeUserSelect } } },
    },
    orderBy: { createdAt: 'desc' },
  })
  return ok({ items: prescriptions, total: prescriptions.length })
}

// POST /api/v1/prescriptions â€” upload a prescription (URL) or attach a doctor's digital one
// Body: { doctorName?, doctorId?, documentUrl?, notes?, issuedAt?, items?: [...] }
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return unauthorized('Authentication required')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  if (session.role === ROLES.PATIENT) {
    if (!session.patientId) return badRequest('Patient profile not found')
    if (!body.documentUrl && !body.items) return badRequest('documentUrl or items required')
  }

  let patientId = body.patientId
  if (session.role === ROLES.PATIENT) patientId = session.patientId
  if (!patientId) return badRequest('patientId required')

  // A doctor may only create (VERIFIED) prescriptions under their own doctor
  // profile; a patient may not attribute an upload to a doctor at all.
  let doctorId: string | null = null
  if (session.role === ROLES.DOCTOR) {
    doctorId = session.doctorId
      || (await db.doctor.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
      || null
    if (!doctorId) return forbidden('Doctor profile not found')
  } else if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN) {
    doctorId = body.doctorId || null
  }

      let tokenNumber: string | null = null
    if (body.routedPharmacyId) {
      // Calculate Daily Token Number
      const startOfDay = new Date()
      startOfDay.setHours(0, 0, 0, 0)
      
      const todayCount = await db.prescription.count({
        where: {
          doctorId,
          pharmacyId: body.routedPharmacyId,
          createdAt: { gte: startOfDay }
        }
      })
      tokenNumber = (todayCount + 1).toString()
    }

    const prescription = await db.prescription.create({
      data: {
        patientId,
        doctorId,
        doctorName: body.doctorName || null,
        status: session.role === ROLES.DOCTOR ? 'VERIFIED' : 'UPLOADED',
        documentUrl: body.documentUrl || null,
        notes: body.notes || null,
        issuedAt: body.issuedAt ? new Date(body.issuedAt) : null,
        verifiedBy: session.role === ROLES.DOCTOR ? session.userId : null,
        verifiedAt: session.role === ROLES.DOCTOR ? new Date() : null,
        pharmacyId: body.routedPharmacyId || null,
        tokenNumber: tokenNumber,
        // Paise: discountAmountPaise preferred; legacy discountAmount is rupees.
        discountAmount:
          body.discountAmountPaise != null && Number.isSafeInteger(body.discountAmountPaise)
            ? BigInt(body.discountAmountPaise)
            : Number.isFinite(Number(body.discountAmount)) && Number(body.discountAmount) > 0
              ? toPaise(Number(body.discountAmount))
              : 0n,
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
    include: { items: true, patient: { include: { user: { select: safeUserSelect } } } },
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




