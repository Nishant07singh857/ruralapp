import { NextRequest } from 'next/server'
import { toPaise } from '@/lib/money'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, notFound, roleGate } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { licenceBlockReason } from '@/lib/licence'
import { hasDoctorPatientRelationship, sanitizePrescriptionCreate } from '@/lib/prescription-access'
import { ROLES } from '@/lib/constants';
import { z } from 'zod'
import { parseBody, arraySchema, idSchema, longTextSchema, numericSchema, paiseSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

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
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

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
async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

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

  // A doctor may only create (VERIFIED) prescriptions under their own
  // doctor profile, for their OWN patients; a patient upload is
  // unverified and carries no trusted attribution (item 17).
  let doctorId: string | null = null
  let serverDoctorName: string | null = null
  if (session.role === ROLES.DOCTOR) {
    const doctor = session.doctorId
      ? await db.doctor.findUnique({
          where: { id: session.doctorId },
          include: { user: { select: { name: true } } },
        })
      : await db.doctor.findUnique({
          where: { userId: session.userId },
          include: { user: { select: { name: true } } },
        })
    if (!doctor || doctor.userId !== session.userId) return forbidden('Doctor profile not found')
    doctorId = doctor.id
    serverDoctorName = doctor.user?.name ?? null
    // No auto-VERIFIED without basis: unverified/licence-expired doctors
    // cannot issue prescriptions at all.
    const block = licenceBlockReason(doctor, 'Doctor')
    if (block) return forbidden(block)
    const validItems = Array.isArray(body.items)
      ? body.items.filter((it: any) => (it?.medicineName || '').toString().trim())
      : []
    if (validItems.length === 0) return badRequest('At least one medicine item is required')
    // P0: a doctor-issued prescription must carry strength, dose,
    // frequency and duration for every medicine — never dose-less.
    const seenNames = new Set<string>()
    for (const it of validItems) {
      const name = (it.medicineName || '').toString().trim()
      if (seenNames.has(name.toLowerCase())) {
        return badRequest(`Medicine "${name}" is listed twice; combine it into one line`, 'RX_DUPLICATE_ITEM')
      }
      seenNames.add(name.toLowerCase())
      if (!(it.strength || '').toString().trim() || !(it.dosage || '').toString().trim() ||
          !(it.frequency || '').toString().trim() || !(it.duration || '').toString().trim()) {
        return badRequest(
          `Strength, dosage, frequency and duration are required for "${name}"`,
          'RX_DOSE_REQUIRED',
        )
      }
      if (it.quantity != null && (!Number.isInteger(Number(it.quantity)) || Number(it.quantity) < 1 || Number(it.quantity) > 999)) {
        return badRequest(`Quantity for "${name}" must be between 1 and 999`, 'RX_QTY_RANGE')
      }
    }
    body.items = validItems
    const [appointments, consents, priorPrescriptionCount] = await Promise.all([
      db.appointment.findMany({
        where: { doctorId, patientId },
        select: { doctorId: true, status: true },
      }),
      db.consent.findMany({ where: { patientId, granteeId: doctorId, granteeType: 'DOCTOR' } }),
      db.prescription.count({ where: { doctorId, patientId } }),
    ])
    if (!hasDoctorPatientRelationship({ doctorId, appointments, consents, priorPrescriptionCount })) {
      return forbidden(
        'This patient is not linked to you yet. Ask the patient for the OTP sent to their phone to link them first.',
      )
    }
  } else if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN) {
    doctorId = body.doctorId || null
    if (doctorId) {
      const doctor = await db.doctor.findUnique({
        where: { id: doctorId },
        include: { user: { select: { name: true } } },
      })
      if (!doctor) return notFound('Doctor not found')
      serverDoctorName = doctor.user?.name ?? null
    }
  }

  // Strip client-supplied attribution/commercial fields by role:
  // patient doctorName/routedPharmacy/discount never reach the DB;
  // doctor discount is stripped; doctorName is server-derived.
  const sanitized = sanitizePrescriptionCreate({
    role: session.role,
    bodyDoctorName: body.doctorName || null,
    bodyRoutedPharmacyId: body.routedPharmacyId || null,
    bodyDiscountAmountPaise: body.discountAmountPaise ?? null,
    bodyDiscountAmountRupees: body.discountAmount ?? null,
    serverDoctorName,
    toPaise,
  })
  const routedPharmacyId = sanitized.routedPharmacyId
  if (routedPharmacyId && session.role === ROLES.DOCTOR) {
    // A doctor may route only to their own approved clinic pharmacy.
    const pharmacy = await db.pharmacy.findUnique({
      where: { id: routedPharmacyId },
      select: { id: true, ownerDoctorId: true, verificationStatus: true },
    })
    if (!pharmacy || pharmacy.ownerDoctorId !== doctorId || pharmacy.verificationStatus !== 'APPROVED') {
      return forbidden('Prescriptions can be routed only to your own approved clinic pharmacy')
    }
  }

  let tokenNumber: string | null = null
  if (routedPharmacyId) {
    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)
    const todayCount = await db.prescription.count({
      where: { doctorId, pharmacyId: routedPharmacyId, createdAt: { gte: startOfDay } },
    })
    tokenNumber = (todayCount + 1).toString()
  }

  const isDoctorIssued = session.role === ROLES.DOCTOR
  const prescription = await db.prescription.create({
    data: {
      patientId,
      doctorId,
      doctorName: sanitized.doctorName,
      status: isDoctorIssued ? 'VERIFIED' : 'UPLOADED',
      verificationStatus: isDoctorIssued ? 'VERIFIED' : 'PENDING',
      documentUrl: body.documentUrl || null,
      notes: body.notes || null,
      issuedAt: body.issuedAt ? new Date(body.issuedAt) : null,
      verifiedBy: isDoctorIssued ? session.userId : null,
      verifiedAt: isDoctorIssued ? new Date() : null,
      pharmacyId: routedPharmacyId,
      tokenNumber,
      discountAmount: sanitized.discountAmountPaise,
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





// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
