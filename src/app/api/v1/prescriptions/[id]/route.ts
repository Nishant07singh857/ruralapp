import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, unauthorized, forbidden, getSession } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { checkConsent } from '@/lib/consent'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'

const patchBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  notes: longTextSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const patchParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']
const PHARMACY_ROLES = ['PHARMACIST', 'PHARMACY_ADMIN']

// Resolve profile ids from the token, falling back to the DB row owned by
// session.userId (older tokens may lack them). Returns null when absent.
async function resolveIds(session: any) {
  const [patient, doctor, pharmacy] = await Promise.all([
    session.patientId ? null : db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }),
    session.doctorId ? null : db.doctor.findUnique({ where: { userId: session.userId }, select: { id: true } }),
    session.pharmacyId ? null : db.pharmacy.findUnique({ where: { userId: session.userId }, select: { id: true } }),
  ])
  return {
    patientId: session.patientId || patient?.id || null,
    doctorId: session.doctorId || doctor?.id || null,
    pharmacyId: session.pharmacyId || pharmacy?.id || null,
  }
}

// Who may see a prescription: admin, the patient, the prescribing doctor
// (or a doctor treating that patient), or the pharmacy it was routed to.
async function canAccess(session: any, prescription: any): Promise<boolean> {
  if (ADMIN_ROLES.includes(session.role)) return true
  const ids = await resolveIds(session)
  if (session.role === 'PATIENT') return !!ids.patientId && prescription.patientId === ids.patientId
  if (session.role === 'DOCTOR') {
    if (!ids.doctorId) return false
    if (prescription.doctorId === ids.doctorId) return true
    // DPDP: a non-prescribing doctor needs the patient's active
    // PRESCRIPTION_SHARE consent (checked fresh — revocation is immediate).
    // An appointment alone is not consent to read past prescriptions.
    const consent = await checkConsent(prescription.patientId, 'PRESCRIPTION_SHARE', {
      type: 'DOCTOR', id: ids.doctorId,
    })
    return consent.allowed
  }
  if (PHARMACY_ROLES.includes(session.role)) {
    return !!ids.pharmacyId && prescription.pharmacyId === ids.pharmacyId
  }
  return false
}

// GET /api/v1/prescriptions/[id] — authenticated + ownership-scoped (404 for non-owners)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const prescription = await db.prescription.findUnique({
    where: { id },
    include: {
      items: true,
      patient: { include: { user: { select: safeUserSelect } } },
      doctor: { include: { user: { select: safeUserSelect } } },
    },
  })
  if (!prescription || !(await canAccess(session, prescription))) return notFound('Prescription not found')
  return ok({ prescription })
}

// PATCH /api/v1/prescriptions/[id] — verify/reject.
// Only admin, the prescribing doctor, or the routed pharmacy; status must be
// explicitly VERIFIED or REJECTED (no default).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  if (![...PHARMACY_ROLES, ...ADMIN_ROLES, 'DOCTOR'].includes(session.role)) {
    return forbidden('Only pharmacists/admins/doctors can verify prescriptions')
  }
  const parsedParams = parseParams(await params, patchParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  if (!['VERIFIED', 'REJECTED'].includes(body.status)) {
    return badRequest('status must be VERIFIED or REJECTED')
  }
  const status = body.status

  const existing = await db.prescription.findUnique({ where: { id } })
  if (!existing) return notFound('Prescription not found')
  // Stricter than read access: a treating-but-not-prescribing doctor may not verify.
  const ids = await resolveIds(session)
  const allowed =
    ADMIN_ROLES.includes(session.role) ||
    (session.role === 'DOCTOR' && !!ids.doctorId && existing.doctorId === ids.doctorId) ||
    (PHARMACY_ROLES.includes(session.role) && !!ids.pharmacyId && existing.pharmacyId === ids.pharmacyId)
  if (!allowed) return notFound('Prescription not found')

  const updated = await db.prescription.update({
    where: { id },
    data: {
      status,
      verifiedAt: new Date(),
      verifiedBy: session.userId,
      notes: body.notes ?? undefined,
    },
    include: { items: true, patient: { include: { user: { select: safeUserSelect } } } },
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
