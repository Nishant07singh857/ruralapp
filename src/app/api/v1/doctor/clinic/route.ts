import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, badRequest, fail, roleGate, forbidden } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import { hashPassword } from '@/lib/auth'
import { randomBytes } from 'crypto'
import { validateNewPassword } from '@/lib/admin-create-user'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, emailSchema, passwordSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
// Optional licence evidence may be supplied up front; it is stored on the
// PENDING pharmacy for the admin verifier — it never self-approves.
const postBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  email: z.union([z.literal(''), emailSchema]).nullable().optional(),
  password: z.union([z.literal(''), passwordSchema]).nullable().optional(),
  address: shortTextSchema.nullable().optional(),
  licenceNumber: shortTextSchema.nullable().optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
  licenceDocumentUrl: documentUrlSchema.nullable().optional(),
})

export const runtime = 'nodejs'

async function GETHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, [ROLES.DOCTOR])
    if (!gate.session) return gate.response
    const session = gate.session
    if (!session.doctorId) return forbidden('Authentication required')

    const doctor = await db.doctor.findUnique({
      where: { id: session.doctorId },
      include: { ownedPharmacies: { include: { user: { select: safeUserSelect } } } },
    })

    return ok({
      clinics: doctor?.ownedPharmacies || [],
      doctor: doctor ? {
        specialty: doctor.specialty, qualification: doctor.qualification,
        consultationFee: Number(doctor.consultationFee), languages: doctor.languages,
        experienceYears: doctor.experienceYears,
      } : null,
    })
  } catch (err: any) {
    log.error({ msg: 'API ERROR GET /api/v1/doctor/clinic:', err: err })
    return fail({ code: 'INTERNAL_ERROR', message: 'An internal error occurred. Please try again later.' }, 500)
  }
}

// POST creates a clinic + linked pharmacy REQUEST (security fix
// 2026-12-16). A doctor must never mint a verified pharmacy: the pharmacy
// admin login is created INACTIVE + unverified, and Pharmacy/Clinic are
// PENDING until an admin verifies licence number + future expiry +
// document (admin/registration-requests) and activates the login. The
// chosen password only becomes usable after that approval.
async function postHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, [ROLES.DOCTOR])
    if (!gate.session) return gate.response
    const session = gate.session
    if (!session.doctorId) return forbidden('Authentication required')

    // Only an APPROVED doctor may open a clinic/pharmacy request.
    const doctor = await db.doctor.findUnique({
      where: { id: session.doctorId },
      select: { id: true, userId: true, verificationStatus: true },
    })
    if (!doctor || doctor.userId !== session.userId) return badRequest('Authentication required')
    if (doctor.verificationStatus !== 'APPROVED') {
      return fail({ code: 'DOCTOR_NOT_VERIFIED', message: 'Only a verified doctor can create a clinic' }, 403)
    }

    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    if (!body.name || !body.email) return badRequest('Name and email required')
    // Invite model (#100): the doctor never chooses/knows the pharmacist's
    // password. A random unusable password is set; after admin approval
    // the pharmacist sets their own via password reset / forced change.
    if (body.password) {
      const passwordVerdict = validateNewPassword(body.password)
      if (!passwordVerdict.ok) return fail({ code: passwordVerdict.code, message: passwordVerdict.message }, 400)
    }

    const email = body.email.toString().toLowerCase().trim()
    const licenceNumber = (body.licenceNumber || '').toString().trim() || null
    const licenceExpiryDate = body.licenceExpiryDate ? new Date(body.licenceExpiryDate) : null
    if (licenceExpiryDate && Number.isNaN(licenceExpiryDate.getTime())) {
      return badRequest('licenceExpiryDate must be a valid date')
    }
    if (licenceExpiryDate && licenceExpiryDate.getTime() <= Date.now()) {
      return badRequest('Licence expiry date is in the past')
    }

    const existingUser = await db.user.findUnique({ where: { email } })
    if (existingUser) return badRequest('Email is already registered')

    const passwordHash = await hashPassword(body.password || randomBytes(32).toString('hex'))

    const clinicId = await db.$transaction(async (tx) => {
      // 1. Pharmacy admin login: INACTIVE + unverified until admin approval.
      const user = await tx.user.create({
        data: {
          email,
          name: body.name + ' Admin',
          role: ROLES.PHARMACY_ADMIN,
          passwordHash,
          active: false,
          isVerified: false,
          mustChangePassword: true,
        } as any,
      })
      const dbRole = await tx.role.upsert({
        where: { name: ROLES.PHARMACY_ADMIN },
        update: {},
        create: { name: ROLES.PHARMACY_ADMIN },
      })
      await tx.userRole.create({ data: { userId: user.id, roleId: dbRole.id } })

      // 2. Pharmacy: PENDING (never APPROVED from this route).
      const pharmacy = await tx.pharmacy.create({
        data: {
          userId: user.id,
          ownerDoctorId: session.doctorId,
          name: body.name,
          address: body.address || 'Clinic Address',
          verificationStatus: 'PENDING',
          licenceNumber,
          drugLicenseNumber: licenceNumber,
          licenceExpiryDate,
          licenceDocumentUrl: body.licenceDocumentUrl || null,
        },
      })
      await tx.pharmacyMember.create({
        data: { pharmacyId: pharmacy.id, userId: user.id, role: 'OWNER' },
      })

      // 3. Clinic + link: PENDING as well.
      const clinic = await tx.clinic.create({
        data: { name: body.name, verificationStatus: 'PENDING' },
      })
      await tx.doctorClinic.create({
        data: { doctorId: session.doctorId!, clinicId: clinic.id, relationshipType: 'OWNER' },
      })

      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'CLINIC_CREATED_PENDING_VERIFICATION',
          resourceType: 'Clinic',
          resourceId: clinic.id,
          metadata: JSON.stringify({ pharmacyId: pharmacy.id, pharmacyUserId: user.id }),
          ipAddress: req.headers.get('x-forwarded-for') || '',
        },
      })
      return clinic.id
    })
    void clinicId

    const updatedDoc = await db.doctor.findUnique({
      where: { id: session.doctorId },
      include: { ownedPharmacies: { include: { user: { select: safeUserSelect } } } },
    })

    return ok({
      clinics: updatedDoc?.ownedPharmacies || [],
      verificationStatus: 'PENDING',
      message: 'Clinic and pharmacy created pending admin verification. The pharmacy login activates only after licence verification.',
    })
  } catch (err: any) {
    log.error({ msg: 'API ERROR POST /api/v1/doctor/clinic:', err: err })
    return fail({ code: 'INTERNAL_ERROR', message: 'An internal error occurred. Please try again later.' }, 500)
  }
}

export const POST = withApiErrorEnvelope(withRateLimit(
  { limit: 5, windowSec: 300, name: 'doctor-clinic-create', failClosed: true },
  postHandler,
))

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)

// PATCH /api/v1/doctor/clinic — doctor updates own clinic settings
// (specialty, qualification, fee, languages, experience).
const patchBodySchema = z.object({
  specialty: shortTextSchema.nullable().optional(),
  qualification: shortTextSchema.nullable().optional(),
  consultationFeePaise: z.number().int().min(0).max(100000000).nullable().optional(),
  languages: shortTextSchema.nullable().optional(),
  experienceYears: z.number().int().min(0).max(80).nullable().optional(),
})
async function patchHandler(req: NextRequest) {
  const gate = await roleGate(req, [ROLES.DOCTOR])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!session.doctorId) return forbidden('Authentication required')
  const parsed = await parseBody(req, patchBodySchema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  const data: any = {}
  if (b.specialty?.trim()) data.specialty = b.specialty.trim()
  if (b.qualification != null) data.qualification = b.qualification.trim() || null
  if (b.consultationFeePaise != null) data.consultationFee = BigInt(b.consultationFeePaise)
  if (b.languages != null) data.languages = b.languages.trim() || null
  if (b.experienceYears != null) data.experienceYears = b.experienceYears
  if (Object.keys(data).length === 0) return badRequest('Nothing to update')
  const doctor = await db.doctor.update({
    where: { id: session.doctorId },
    data,
    select: { specialty: true, qualification: true, consultationFee: true, languages: true, experienceYears: true },
  })
  return ok({ doctor: { ...doctor, consultationFee: Number(doctor.consultationFee) } })
}
export const PATCH = withApiErrorEnvelope(patchHandler)
