import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { hashPassword } from '@/lib/auth'
import { z } from 'zod'
import { parseBody, emailSchema, passwordSchema, shortTextSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'

export const runtime = 'nodejs'
const schema = z.object({
  role: z.enum(['PHARMACY', 'DOCTOR', 'LAB', 'DELIVERY']),
  name: shortTextSchema, email: emailSchema, password: passwordSchema,
  phone: shortTextSchema.optional(), orgName: shortTextSchema.optional(),
  licenceNumber: shortTextSchema.optional(), specialty: shortTextSchema.optional(),
  qualification: shortTextSchema.optional(), city: shortTextSchema.optional(),
  address: z.string().max(500).optional(), pincode: shortTextSchema.optional(),
  vehicleType: shortTextSchema.optional(),
})
const ROLE_MAP = { PHARMACY: 'PHARMACY_ADMIN', DOCTOR: 'DOCTOR', LAB: 'LAB_ADMIN', DELIVERY: 'DELIVERY_PARTNER' } as const

async function handler(req: NextRequest) {
  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  if (b.role !== 'DELIVERY' && !b.licenceNumber) return badRequest('Licence / registration number is required')
  if ((b.role === 'PHARMACY' || b.role === 'LAB') && !b.orgName) return badRequest('Organisation name is required')
  const email = b.email.toLowerCase().trim()
  const existing = await db.user.findUnique({ where: { email }, select: { active: true } })
  if (existing) return badRequest(existing.active
    ? 'Email already registered. Please log in.'
    : 'A registration with this email is already waiting for admin verification.')
  const passwordHash = await hashPassword(b.password)
  const role = ROLE_MAP[b.role]
  await db.$transaction(async (tx) => {
    // active=false: cannot log in until admin verifies and allows (papa rule).
    const user = await tx.user.create({ data: { email, name: b.name, phone: b.phone || null, passwordHash, role, active: false } })
    const r = await tx.role.upsert({ where: { name: role }, update: {}, create: { name: role, description: role } })
    await tx.userRole.create({ data: { userId: user.id, roleId: r.id } })
    if (b.role === 'DOCTOR') await tx.doctor.create({ data: { userId: user.id, specialty: b.specialty || 'General', qualification: b.qualification || null, registrationNumber: b.licenceNumber, licenceNumber: b.licenceNumber, verificationStatus: 'PENDING' } })
    if (b.role === 'PHARMACY') await tx.pharmacy.create({ data: { userId: user.id, name: b.orgName!, ownerName: b.name, address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null, drugLicenseNumber: b.licenceNumber, verificationStatus: 'PENDING' } })
    if (b.role === 'LAB') await tx.lab.create({ data: { userId: user.id, name: b.orgName!, ownerName: b.name, address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null, licenseNumber: b.licenceNumber, verificationStatus: 'PENDING' } })
    if (b.role === 'DELIVERY') await tx.deliveryPartnerProfile.create({ data: { userId: user.id, vehicleType: b.vehicleType || null, available: false } })
  })
  return ok({ status: 'PENDING_VERIFICATION' })
}
export const POST = withRateLimit({ limit: 5, windowSec: 60, name: 'register-request' }, handler)
