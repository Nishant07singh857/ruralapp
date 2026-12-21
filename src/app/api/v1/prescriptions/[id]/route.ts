import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, unauthorized, forbidden, getSession } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { checkPrescriptionAccess, logPrescriptionAccess, resolveActorIds } from '@/lib/prescription-read-access'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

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

// GET /api/v1/prescriptions/[id] — authenticated + ownership-scoped (404 for non-owners)
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
  if (!prescription) return notFound('Prescription not found')
  const access = await checkPrescriptionAccess(session as any, prescription)
  if (!access.allowed) return notFound('Prescription not found')
  if (access.basis !== 'PATIENT_OWNER') {
    await logPrescriptionAccess({
      prescriptionId: prescription.id, actorId: session.userId, actorRole: session.role,
      basis: access.basis, action: 'READ',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    })
  }
  return ok({ prescription })
}

// PATCH /api/v1/prescriptions/[id] — verify/reject.
// Only admin, the prescribing doctor, or the routed pharmacy; status must be
// explicitly VERIFIED or REJECTED (no default).
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
  const ids = await resolveActorIds(session as any)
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

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
