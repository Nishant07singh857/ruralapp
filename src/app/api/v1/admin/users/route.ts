import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, forbidden, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseQuery, parseBody, idSchema, emailSchema, phoneSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { evaluateLicenceApproval, normalizeVehicleType } from '@/lib/registration-verify'
import { hashPassword } from '@/lib/auth'
import { ADMIN_CREATABLE_ROLES, canAdminCreateRole, generateTemporaryPassword, profileKindForRole } from '@/lib/admin-create-user'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import {
  CONFIRM_PHRASES, validateSensitiveAction, idempotencyMetadataNeedle,
} from '@/lib/admin-sensitive-action'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { revokeAllRefreshFamilies } from '@/lib/universal-login'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  role: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/users
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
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
// role revokes the target's sessions completely: every refresh family is
// revoked first (a retained refresh cookie would otherwise mint a fresh
// JWT under the new role, defeating the revocation), then tokenVersion++
// in the role update kills old-role access JWTs. If refresh revocation
// fails the role is NOT changed (503, fail-closed). The change is
// audit-logged with before/after.
async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, ['SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'changing a user role')
  if (mfaGate) return mfaGate
  const parsed = await parseBody(req, roleChangeSchema)
  if (!parsed.ok) return parsed.response
  const { userId, role } = parsed.data
  if (userId === session.userId) return badRequest('You cannot change your own role')
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
  if (!target) return badRequest('User not found')
  if (target.role === role) return ok({ userId, role, unchanged: true })
  let refreshFamiliesRevoked: number
  try {
    refreshFamiliesRevoked = await revokeAllRefreshFamilies(db, userId)
  } catch {
    return fail(
      {
        code: 'SESSION_REVOCATION_FAILED',
        message: 'Could not revoke the user\'s refresh sessions; role was NOT changed. Please retry.',
      },
      503,
    )
  }
  const updated = await db.user.update({
    where: { id: userId },
    data: { role, tokenVersion: { increment: 1 } },
    select: { id: true, role: true },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'USER_ROLE_CHANGED',
      resourceType: 'User', resourceId: userId,
      metadata: JSON.stringify({ from: target.role, to: role, refreshFamiliesRevoked }),
    },
  })
  return ok({ userId: updated.id, role: updated.role, sessionsRevoked: true, refreshFamiliesRevoked })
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
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).optional(),
  licenceDocumentUrl: documentUrlSchema.optional(),
  vehicleType: shortTextSchema.optional(),
  // Privileged-ID (ADMIN/SUPER_ADMIN) sensitive-action fields (HIGH 21).
  confirmText: z.string().max(64).optional(),
  reason: z.string().max(500).optional(),
  idempotencyKey: z.string().max(128).optional(),
})

// POST /api/v1/admin/users — admin creates an ID for ANY role with a
// generated temporary password. The plaintext is returned ONCE in this
// response (admin hands it over); only its bcrypt hash is stored, it is
// never logged/audited, and mustChangePassword=true forces the user to
// set their own password on first login (other APIs blocked until then).
// Plain ADMIN cannot mint ADMIN/SUPER_ADMIN (SUPER_ADMIN only); MFA
// step-up required like role change. Admin-created doctor/pharmacy/lab
// profiles are APPROVED only with full licence evidence (number + future
// expiry + document, via evaluateLicenceApproval); otherwise the profile
// is created PENDING for the normal verify flow — never auto-approved.
async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'creating a user ID')
  if (mfaGate) return mfaGate
  const parsed = await parseBody(req, createUserSchema)
  if (!parsed.ok) return parsed.response
  const b = parsed.data
  // Free-text vehicle must normalize to the DB enum (raw "Bike" 500'd on
  // the check constraint) — same helper as partner register-request.
  const vehicle = normalizeVehicleType(b.vehicleType)
  if (!vehicle.ok) return fail({ code: vehicle.code, message: vehicle.message }, 400)
  if (!canAdminCreateRole(session.role, b.role)) {
    return forbidden('Only a super admin can create an ADMIN or SUPER_ADMIN ID')
  }
  // Minting a privileged ID: typed confirmation + audit-logged reason +
  // idempotency key on top of MFA. A replayed key never re-reveals a
  // temporary password (409; the account already exists).
  const privileged = b.role === 'ADMIN' || b.role === 'SUPER_ADMIN'
  let sensitive: { reason: string; idempotencyKey: string } | null = null
  if (privileged) {
    const verdict = validateSensitiveAction(b, CONFIRM_PHRASES.createPrivilegedId)
    if (!verdict.ok) {
      return fail(
        { code: verdict.code, message: verdict.message, details: { expectedConfirmText: verdict.expectedConfirmText } },
        400,
      )
    }
    sensitive = verdict
    const prior = await db.auditLog.findFirst({
      where: {
        action: 'ADMIN_USER_CREATED',
        metadata: { contains: idempotencyMetadataNeedle(verdict.idempotencyKey) },
      },
      select: { id: true },
    })
    if (prior) {
      return fail(
        { code: 'IDEMPOTENCY_REPLAY', message: 'This idempotencyKey already created an ID; the temporary password cannot be shown again. Use forgot-password for that account.' },
        409,
      )
    }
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

  // Licence gate for partner profiles (same evidence bar as approval).
  const profileKind = profileKindForRole(b.role)
  const licenceEvidence = {
    licenceNumber: b.licenceNumber || null,
    licenceExpiryDate: b.licenceExpiryDate ?? null,
    licenceDocumentUrl: b.licenceDocumentUrl || null,
  }
  const licenceVerdict =
    profileKind === 'doctor' || profileKind === 'pharmacy' || profileKind === 'lab'
      ? evaluateLicenceApproval(licenceEvidence)
      : null
  const profileApproved = licenceVerdict?.ok === true
  const profileVerificationStatus = licenceVerdict
    ? profileApproved
      ? 'APPROVED'
      : 'PENDING'
    : null
  const storedLicence = {
    licenceNumber: profileApproved ? licenceVerdict.licenceNumber : b.licenceNumber || null,
    licenceExpiryDate: profileApproved
      ? licenceVerdict.licenceExpiryDate
      : b.licenceExpiryDate
        ? new Date(b.licenceExpiryDate)
        : null,
    licenceDocumentUrl: profileApproved ? licenceVerdict.licenceDocumentUrl : b.licenceDocumentUrl || null,
    verificationStatus: profileVerificationStatus ?? 'PENDING',
    verifiedAt: profileApproved ? new Date() : null,
    verifiedBy: profileApproved ? session.userId : null,
  }
  // An unparseable supplied expiry must not be persisted as Invalid Date.
  if (storedLicence.licenceExpiryDate && Number.isNaN(storedLicence.licenceExpiryDate.getTime())) {
    storedLicence.licenceExpiryDate = null
  }

  const temporaryPassword = generateTemporaryPassword()
  const passwordHash = await hashPassword(temporaryPassword)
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
            registrationNumber: storedLicence.licenceNumber, ...storedLicence,
          },
        })
      } else if (kind === 'pharmacy') {
        await tx.pharmacy.create({
          data: {
            userId: created.id, name: b.orgName || b.name, ownerName: b.name,
            address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null,
            drugLicenseNumber: storedLicence.licenceNumber, ...storedLicence,
          },
        })
      } else if (kind === 'lab') {
        await tx.lab.create({
          data: {
            userId: created.id, name: b.orgName || b.name, ownerName: b.name,
            address: b.address || b.city || '', city: b.city || null, pincode: b.pincode || null,
            licenseNumber: storedLicence.licenceNumber, ...storedLicence,
          },
        })
      } else if (kind === 'delivery') {
        await tx.deliveryPartnerProfile.create({ data: { userId: created.id, vehicleType: vehicle.vehicleType, available: false } })
      }
      await tx.auditLog.create({
        data: {
          actorId: session.userId, actorRole: session.role, action: 'ADMIN_USER_CREATED',
          resourceType: 'User', resourceId: created.id,
          // Role + flag only — the temporary password is NEVER audited.
          metadata: JSON.stringify({
            role: b.role, mustChangePassword: true, profileVerificationStatus,
            ...(sensitive ? { reason: sensitive.reason, idempotencyKey: sensitive.idempotencyKey } : {}),
          }),
        },
      })
      return created
    })
    return ok(
      {
        user,
        temporaryPassword,
        mustChangePassword: true,
        ...(profileVerificationStatus ? { profileVerificationStatus } : {}),
        note: 'Temporary password shown once — hand it to the user now. They must set their own password on first login.',
      },
      201,
    )
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return fail({ code: 'ACCOUNT_EXISTS', message: 'An account with that email or phone already exists' }, 409)
    }
    log.error({ msg: '[admin/users] create failed:', err: err instanceof Error ? err.message : 'unknown' })
    return fail({ code: 'CREATE_FAILED', message: 'Could not create the user ID. Please retry.' }, 500)
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
