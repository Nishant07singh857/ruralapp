import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { hashPassword } from '@/lib/auth'
import { validateNewPassword } from '@/lib/admin-create-user'
import { evaluateLicenceSubmission, normalizeVehicleType } from '@/lib/registration-verify'
import { z } from 'zod'
import { parseBody, emailSchema, passwordSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const schema = z.object({
  role: z.enum(['PHARMACY', 'DOCTOR', 'LAB', 'DELIVERY', 'ASHA']),
  name: shortTextSchema, email: emailSchema, password: passwordSchema,
  phone: shortTextSchema.optional(), orgName: shortTextSchema.optional(),
  licenceNumber: shortTextSchema.optional(), specialty: shortTextSchema.optional(),
  qualification: shortTextSchema.optional(), city: shortTextSchema.optional(),
  address: z.string().max(500).optional(), pincode: shortTextSchema.optional(),
  vehicleType: shortTextSchema.optional(),
  // ASHA: gaon zaroori hai (city fallback for forms that only send city).
  village: shortTextSchema.optional(),
  // Licence evidence (security fix 2026-12-16): required for
  // pharmacy/doctor/lab so approval can verify number+expiry+document.
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).optional(),
  licenceDocumentUrl: documentUrlSchema.optional(),
})
const ROLE_MAP = { PHARMACY: 'PHARMACY_ADMIN', DOCTOR: 'DOCTOR', LAB: 'LAB_ADMIN', DELIVERY: 'DELIVERY_PARTNER', ASHA: 'ASHA_WORKER' } as const

async function handler(req: NextRequest) {
  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  if ((b.role === 'PHARMACY' || b.role === 'LAB') && !b.orgName) return badRequest('Organisation name is required')
  const village = (b.village || b.city || '').trim()
  if (b.role === 'ASHA' && !village) return badRequest('Village is required for ASHA registration')
  const passwordVerdict = validateNewPassword(b.password)
  if (!passwordVerdict.ok) return fail({ code: passwordVerdict.code, message: passwordVerdict.message }, 400)
  // Free-text vehicle ("Bike" / "Cycle") must normalize to the DB enum —
  // raw text hit the check constraint and 500'd the whole application.
  const vehicle = normalizeVehicleType(b.vehicleType)
  if (!vehicle.ok) return fail({ code: vehicle.code, message: vehicle.message }, 400)

  // Fail closed: no licence evidence, no registration request.
  let licence: { licenceNumber: string; licenceExpiryDate: Date; licenceDocumentUrl: string } | null = null
  if (b.role !== 'DELIVERY' && b.role !== 'ASHA') {
    const verdict = evaluateLicenceSubmission({
      licenceNumber: b.licenceNumber,
      licenceExpiryDate: b.licenceExpiryDate,
      licenceDocumentUrl: b.licenceDocumentUrl,
    })
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, 400)
    licence = verdict
  }

  const email = b.email.toLowerCase().trim()
  const existing = await db.user.findUnique({ where: { email }, select: { active: true } })
  if (existing) return badRequest(existing.active
    ? 'Email already registered. Please log in.'
    : 'A registration with this email is already waiting for admin verification.')
  const passwordHash = await hashPassword(b.password)
  const role = ROLE_MAP[b.role]
  await db.$transaction(async (tx) => {
    // active=false: cannot log in until admin verifies and allows (papa rule).
    const user = await tx.user.create({ data: { email, name: b.name, phone: b.phone || null, passwordHash, role, active: false, isVerified: false } })
    const r = await tx.role.upsert({ where: { name: role }, update: {}, create: { name: role, description: role } })
    await tx.userRole.create({ data: { userId: user.id, roleId: r.id } })
    if (b.role === 'DOCTOR') await tx.doctor.create({ data: { userId: user.id, specialty: b.specialty || 'General', qualification: b.qualification || null, registrationNumber: licence!.licenceNumber, licenceNumber: licence!.licenceNumber, licenceExpiryDate: licence!.licenceExpiryDate, licenceDocumentUrl: licence!.licenceDocumentUrl, verificationStatus: 'PENDING' } })
    if (b.role === 'PHARMACY') await tx.pharmacy.create({ data: { userId: user.id, name: b.orgName!, ownerName: b.name, address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null, drugLicenseNumber: licence!.licenceNumber, licenceNumber: licence!.licenceNumber, licenceExpiryDate: licence!.licenceExpiryDate, licenceDocumentUrl: licence!.licenceDocumentUrl, verificationStatus: 'PENDING' } })
    if (b.role === 'LAB') await tx.lab.create({ data: { userId: user.id, name: b.orgName!, ownerName: b.name, address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null, licenseNumber: licence!.licenceNumber, licenceNumber: licence!.licenceNumber, licenceExpiryDate: licence!.licenceExpiryDate, licenceDocumentUrl: licence!.licenceDocumentUrl, verificationStatus: 'PENDING' } })
    if (b.role === 'DELIVERY') await tx.deliveryPartnerProfile.create({ data: { userId: user.id, vehicleType: vehicle.vehicleType, available: false } })
    // AshaWorker.active model default true hai — pending me explicitly
    // false, admin approve par hi true hoga (user.active ke saath).
    if (b.role === 'ASHA') await tx.ashaWorker.create({ data: { userId: user.id, village, active: false } })
  })
  return ok({ status: 'PENDING_VERIFICATION' })
}
export const POST = withApiErrorEnvelope(withRateLimit({ limit: 5, windowSec: 60, name: 'register-request', failClosed: true }, handler))
