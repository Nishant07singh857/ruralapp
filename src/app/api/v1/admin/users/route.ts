import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, forbidden, requireRole } from '@/lib/api'
import { z } from 'zod'
import { parseQuery, parseBody, idSchema, emailSchema, phoneSchema, shortTextSchema } from '@/lib/validation'
import { hashPassword } from '@/lib/auth'
import { ADMIN_CREATABLE_ROLES, canAdminCreateRole, generateTemporaryPassword, profileKindForRole } from '@/lib/admin-create-user'
import { adminMfaGate } from '@/lib/admin-mfa-gate'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  role: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/users
export async function GET(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const url = new URL(req.url)
  const role = url.searchParams.get('role')
  const where: any = {}
  if (role) where.role = role
  const users = await db.user.findMany({
    where,
    include: { patient: true, doctor: true, pharmacy: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  // Strip sensitive fields before sending to client
  const safeUsers = users.map(({ passwordHash, otpHash, passwordResetToken, fcmToken, ...u }: any) => u)
  return ok({ items: safeUsers, total: safeUsers.length })
}


const roleChangeSchema = z.object({
  userId: idSchema,
  role: z.enum(['PATIENT', 'FAMILY_MEMBER', 'DOCTOR', 'PHARMACIST', 'PHARMACY_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN', 'LAB_OPERATOR', 'SUPPORT_AGENT', 'ASHA_WORKER', 'ADMIN', 'SUPER_ADMIN']),
})

// PATCH /api/v1/admin/users — change a user's role.
// SUPER_ADMIN only + MFA step-up (privilege escalation surface). Changing a
// role revokes the target's sessions (tokenVersion++) so old-role JWTs die
// immediately; the change is audit-logged with before/after.
export async function PATCH(req: NextRequest) {
  const session = await requireRole(req, ['SUPER_ADMIN'])
  if (!session) return badRequest('Super admin access required')
  const mfaGate = adminMfaGate(session, 'changing a user role')
  if (mfaGate) return mfaGate
  const parsed = await parseBody(req, roleChangeSchema)
  if (!parsed.ok) return parsed.response
  const { userId, role } = parsed.data
  if (userId === session.userId) return badRequest('You cannot change your own role')
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
  if (!target) return badRequest('User not found')
  if (target.role === role) return ok({ userId, role, unchanged: true })
  const updated = await db.user.update({
    where: { id: userId },
    data: { role, tokenVersion: { increment: 1 } },
    select: { id: true, role: true },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'USER_ROLE_CHANGED',
      resourceType: 'User', resourceId: userId,
      metadata: JSON.stringify({ from: target.role, to: role }),
    },
  })
  return ok({ userId: updated.id, role: updated.role, sessionsRevoked: true })
}

const createUserSchema = z.object({
  name: shortTextSchema.min(1),
  email: emailSchema,
  phone: phoneSchema.optional(),
  role: z.enum(ADMIN_CREATABLE_ROLES),
  preferredLanguage: shortTextSchema.optional(),
  // Optional profile details so partner panels open complete; sensible
  // defaults (org name = person's name) apply when omitted.
  specialty: shortTextSchema.optional(),
  orgName: shortTextSchema.optional(),
  address: z.string().trim().max(500).optional(),
  city: shortTextSchema.optional(),
  pincode: shortTextSchema.optional(),
  licenceNumber: shortTextSchema.optional(),
  vehicleType: shortTextSchema.optional(),
})

// POST /api/v1/admin/users — admin creates an ID for ANY role with a
// generated temporary password. The plaintext is returned ONCE in this
// response (admin hands it over); only its bcrypt hash is stored, it is
// never logged/audited, and mustChangePassword=true forces the user to
// set their own password on first login (other APIs blocked until then).
// Plain ADMIN cannot mint ADMIN/SUPER_ADMIN (SUPER_ADMIN only); MFA
// step-up required like role change. Admin-created partner profiles are
// APPROVED (the admin is the verifier) so the panel opens immediately.
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const mfaGate = adminMfaGate(session, 'creating a user ID')
  if (mfaGate) return mfaGate
  const parsed = await parseBody(req, createUserSchema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  if (!canAdminCreateRole(session.role, b.role)) {
    return forbidden('Only a super admin can create an ADMIN or SUPER_ADMIN ID')
  }
  const email = b.email.toLowerCase().trim()
  const existing = await db.user.findFirst({
    where: { OR: [{ email }, ...(b.phone ? [{ phone: b.phone }] : [])] },
    select: { id: true, email: true },
  })
  if (existing) {
    return fail(
      { code: 'ACCOUNT_EXISTS', message: existing.email === email ? 'An account with that email already exists' : 'Phone number already registered' },
      409,
    )
  }

  const temporaryPassword = generateTemporaryPassword()
  const passwordHash = await hashPassword(temporaryPassword)
  const now = new Date()
  try {
    const user = await db.$transaction(async (tx) => {
      const created: any = await tx.user.create({
        data: {
          email,
          phone: b.phone || null,
          name: b.name,
          role: b.role,
          passwordHash,
          preferredLanguage: b.preferredLanguage || 'hi',
          active: true,
          isVerified: false, // email/phone not yet proven by the user
          mustChangePassword: true,
        } as any,
        select: { id: true, email: true, phone: true, name: true, role: true, active: true, mustChangePassword: true, createdAt: true } as any,
      })
      const roleRow = await tx.role.upsert({
        where: { name: b.role },
        update: {},
        create: { name: b.role, description: b.role },
      })
      await tx.userRole.create({ data: { userId: created.id, roleId: roleRow.id } })
      const kind = profileKindForRole(b.role)
      if (kind === 'patient') {
        await tx.patient.create({ data: { userId: created.id, city: b.city || null, pincode: b.pincode || null, address: b.address || null } })
      } else if (kind === 'doctor') {
        await tx.doctor.create({
          data: {
            userId: created.id, specialty: b.specialty || 'General',
            registrationNumber: b.licenceNumber || null, licenceNumber: b.licenceNumber || null,
            verificationStatus: 'APPROVED', verifiedAt: now, verifiedBy: session.userId,
          },
        })
      } else if (kind === 'pharmacy') {
        await tx.pharmacy.create({
          data: {
            userId: created.id, name: b.orgName || b.name, ownerName: b.name,
            address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null,
            drugLicenseNumber: b.licenceNumber || null, licenceNumber: b.licenceNumber || null,
            verificationStatus: 'APPROVED', verifiedAt: now, verifiedBy: session.userId,
          },
        })
      } else if (kind === 'lab') {
        await tx.lab.create({
          data: {
            userId: created.id, name: b.orgName || b.name, ownerName: b.name,
            address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null,
            licenseNumber: b.licenceNumber || null, licenceNumber: b.licenceNumber || null,
            verificationStatus: 'APPROVED', verifiedAt: now, verifiedBy: session.userId,
          },
        })
      } else if (kind === 'delivery') {
        await tx.deliveryPartnerProfile.create({ data: { userId: created.id, vehicleType: b.vehicleType || null, available: false } })
      }
      await tx.auditLog.create({
        data: {
          actorId: session.userId, actorRole: session.role, action: 'ADMIN_USER_CREATED',
          resourceType: 'User', resourceId: created.id,
          // Role + flag only — the temporary password is NEVER audited.
          metadata: JSON.stringify({ role: b.role, mustChangePassword: true }),
        },
      })
      return created
    })
    return ok(
      {
        user,
        temporaryPassword,
        mustChangePassword: true,
        note: 'Temporary password shown once — hand it to the user now. They must set their own password on first login.',
      },
      201,
    )
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return fail({ code: 'ACCOUNT_EXISTS', message: 'An account with that email or phone already exists' }, 409)
    }
    console.error('[admin/users] create failed:', err instanceof Error ? err.message : 'unknown')
    return fail({ code: 'CREATE_FAILED', message: 'Could not create the user ID. Please retry.' }, 500)
  }
}
