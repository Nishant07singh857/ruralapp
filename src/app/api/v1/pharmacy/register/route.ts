import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { hashPassword } from '@/lib/auth'
import { validateNewPassword } from '@/lib/admin-create-user'
import { relay, channels, events } from '@/lib/realtime'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, emailSchema, latitudeSchema, longitudeSchema, passwordSchema, phoneStringSchema, pincodeSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const pharmacyRegisterHandlerBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  ownerName: shortTextSchema.nullable().optional(),
  email: z.union([z.literal(''), emailSchema]).nullable().optional(),
  phone: z.union([z.literal(''), phoneStringSchema]).nullable().optional(),
  password: z.union([z.literal(''), passwordSchema]).nullable().optional(),
  address: z.string().max(10000).nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
  city: shortTextSchema.nullable().optional(),
  state: shortTextSchema.nullable().optional(),
  drugLicenseNumber: scalarSchema.nullable().optional(),
  licenceExpiryDate: z.string().max(64).nullable().optional(),
  licenceDocumentUrl: z.string().max(2000).nullable().optional(),
  operatingHours: z.string().max(500).nullable().optional(),
  bankAccount: scalarSchema.nullable().optional(),
  latitude: latitudeSchema.nullable().optional(),
  longitude: longitudeSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/pharmacy/register
// Public route (no auth required). Lets a pharmacy owner self-register.
// Creates:
//   1. a User with role PHARMACY_ADMIN + bcrypt-hashed password (verified=false)
//   2. a Pharmacy with verificationStatus='PENDING'
//   3. a Notification to every ADMIN/SUPER_ADMIN user about the pending pharmacy
//   4. an audit-log entry
//
// Rate limit: 3 per minute per IP (anti-abuse).
async function pharmacyRegisterHandler(req: NextRequest) {
  const parsedBody = await parseBody(req, pharmacyRegisterHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const name = (body.name || '').toString().trim()
  const ownerName = (body.ownerName || '').toString().trim()
  const email = (body.email || '').toString().toLowerCase().trim()
  const phone = (body.phone || '').toString().trim()
  const password = (body.password || '').toString()
  const address = (body.address || '').toString().trim()
  const pincode = (body.pincode || '').toString().trim()
  const city = (body.city || '').toString().trim()
  const state = (body.state || '').toString().trim()
  const drugLicenseNumber = (body.drugLicenseNumber || '').toString().trim()
  const operatingHours = (body.operatingHours || '').toString().trim()
  const bankAccount = (body.bankAccount || '').toString().trim() || undefined
  const latitude = typeof body.latitude === 'number' ? body.latitude : null
  const longitude = typeof body.longitude === 'number' ? body.longitude : null

  // Required-field validation
  if (!name || !ownerName || !email || !phone || !password) {
    return badRequest('Pharmacy name, owner name, email, phone and password are required')
  }
  if (!address || !pincode || !city || !state) {
    return badRequest('Address, pincode, city and state are required')
  }
  if (!drugLicenseNumber) {
    return badRequest('Drug licence number is required for verification')
  }
  const licenceExpiryDate = (body.licenceExpiryDate || '').toString().trim()
  const licenceDocumentUrl = (body.licenceDocumentUrl || '').toString().trim()
  if (!licenceExpiryDate || isNaN(new Date(licenceExpiryDate).getTime())) {
    return badRequest('Drug licence expiry date is required')
  }
  const expiryMs = new Date(licenceExpiryDate).getTime()
  if (expiryMs < Date.now() || expiryMs > Date.now() + 30 * 365.25 * 86400_000) {
    return badRequest('Drug licence expiry date is not valid')
  }
  if (!licenceDocumentUrl) {
    return badRequest('Drug licence document is required for verification')
  }
  const passwordVerdict = validateNewPassword(password)
  if (!passwordVerdict.ok) return fail({ code: passwordVerdict.code, message: passwordVerdict.message }, 400)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return badRequest('Invalid email address')
  if (!/^[6-9]\d{9}$/.test(phone)) return badRequest('Phone must be a valid 10-digit Indian mobile')

  // Uniqueness checks
  const existingEmail = await db.user.findUnique({ where: { email } })
  if (existingEmail) return badRequest('An account with that email already exists')
  const existingPhone = await db.user.findUnique({ where: { phone } })
  if (existingPhone) return badRequest('Phone number already registered')
  const existingLicense = await db.pharmacy.findFirst({ where: { drugLicenseNumber } })
  if (existingLicense) return badRequest('A pharmacy with this drug licence is already on Swasth')

  // Create user + pharmacy (transactional)
  const passwordHash = await hashPassword(password)
  const user = await db.user.create({
    data: {
      email,
      phone,
      name: ownerName,
      role: 'PHARMACY_ADMIN',
      passwordHash,
      isVerified: false,
      // active=false: PENDING pharmacy must not log in until admin verifies
      // and allows (papa rule; schema default is true, login checks active).
      active: false,
    },
  })

  const pharmacy = await db.pharmacy.create({
    data: {
      userId: user.id,
      name,
      ownerName,
      address,
      pincode,
      city,
      state,
      drugLicenseNumber,
      licenceNumber: drugLicenseNumber,
      licenceExpiryDate: new Date(licenceExpiryDate),
      licenceDocumentUrl,
      operatingHours: operatingHours || null,
      bankAccount: bankAccount || null,
      latitude,
      longitude,
      verificationStatus: 'PENDING',
    },
  })

  // Notify admins
  const admins = await db.user.findMany({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } } })
  await Promise.all(
    admins.map((a) =>
      db.notification.create({
        data: {
          userId: a.id,
          type: 'PHARMACY_PENDING_VERIFICATION',
          title: 'New pharmacy pending verification',
          message: `"${pharmacy.name}" (${pharmacy.city}, ${pharmacy.state}) registered. Drug licence ${pharmacy.drugLicenseNumber}.`,
          data: JSON.stringify({ pharmacyId: pharmacy.id, ownerUserId: user.id }),
        },
      })
    )
  )
  // Realtime push to admins (best-effort)
  for (const a of admins) {
    relay({ channel: channels.user(a.id), event: events.NOTIFICATION, payload: { type: 'PHARMACY_PENDING_VERIFICATION', pharmacyId: pharmacy.id } })
  }

  // Audit
  await db.auditLog.create({
    data: {
      actorId: user.id,
      actorRole: user.role,
      action: 'PHARMACY_REGISTERED',
      resourceType: 'Pharmacy',
      resourceId: pharmacy.id,
      metadata: JSON.stringify({ name, email, drugLicenseNumber, city, state }),
      ipAddress: req.headers.get('x-forwarded-for') || '',
    },
  })

  return ok({
    ok: true,
    message: 'Pharmacy registration submitted. Verification typically takes 24–48 hours. We will email you once verified.',
    pharmacy: {
      id: pharmacy.id,
      name: pharmacy.name,
      verificationStatus: pharmacy.verificationStatus,
    },
  })
}

export const POST = withApiErrorEnvelope(withRateLimit({ limit: 3, windowSec: 60, name: 'pharmacy-register', message: 'Too many registration attempts. Please wait a minute.' }, pharmacyRegisterHandler))
