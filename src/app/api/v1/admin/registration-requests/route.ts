import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, roleGate } from '@/lib/api'
import { evaluateAshaVerifyTransition, evaluateDeliveryVerifyTransition, evaluateLicenceApproval, evaluateVerifyTransition, mergeLicenceEvidence } from '@/lib/registration-verify'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { z } from 'zod'
import { parseBody, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
export const runtime = 'nodejs'
// GET: all pending registration requests. POST {kind,id,status,reason?}: verify & allow (activates login) or reject.
// Only PENDING requests may move: re-deciding an APPROVED partner would
// deactivate a live login, and an unknown id must 404, never 500.
//
// Delivery/ASHA have no verificationStatus column: pending = inactive
// login (+ inactive AshaWorker profile), and a REJECTED one stays
// inactive too — so "already rejected" is read from the
// REGISTRATION_REJECTED audit row written in the decision transaction
// (resourceType = kind, resourceId = userId). Rejected delivery/ASHA
// requests are excluded from GET and can never be re-decided/flipped.
async function rejectedProfileUserIds(): Promise<string[]> {
  const rows = await db.auditLog.findMany({
    where: { action: 'REGISTRATION_REJECTED', resourceType: { in: ['DELIVERY', 'ASHA'] } },
    select: { resourceId: true },
    distinct: ['resourceId'],
  })
  return rows.map((r) => r.resourceId).filter((id): id is string => Boolean(id))
}
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const rejectedIds = await rejectedProfileUserIds()
  const [pharmacies, doctors, labs, delivery, ashaUsers] = await Promise.all([
    db.pharmacy.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.doctor.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.lab.findMany({ where: { verificationStatus: 'PENDING' }, include: { user: { select: { email: true, phone: true, name: true } } }, orderBy: { createdAt: 'desc' } }),
    db.user.findMany({ where: { role: 'DELIVERY_PARTNER', active: false, id: { notIn: rejectedIds }, deliveryPartnerProfile: { isNot: null } }, select: { id: true, email: true, phone: true, name: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
    db.user.findMany({
      where: { role: 'ASHA_WORKER', active: false, id: { notIn: rejectedIds }, ashaWorker: { is: { active: false } } },
      select: {
        id: true, email: true, phone: true, name: true, createdAt: true,
        ashaWorker: { select: { id: true, village: true, block: true, district: true, state: true, active: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ])
  const asha = ashaUsers.map((u) => ({ ...u, village: u.ashaWorker?.village ?? null }))
  return ok({ pharmacies, doctors, labs, delivery, asha })
}
const schema = z.object({
  kind: z.enum(['PHARMACY', 'DOCTOR', 'LAB', 'DELIVERY', 'ASHA']),
  id: z.string().min(1),
  status: z.enum(['APPROVED', 'REJECTED']),
  reason: z.string().max(500).optional(),
  // Admin may supply/complete licence evidence at approval time (e.g. for
  // doctor-created pharmacies); approval still requires all three.
  licenceNumber: shortTextSchema.optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).optional(),
  licenceDocumentUrl: documentUrlSchema.optional(),
})
async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  // Sensitive admin write (activates a partner login): MFA step-up gate,
  // same helper as licence verify / payout approve (see admin-mfa-gate).
  const mfaGate = adminMfaGate(session, 'deciding a registration request')
  if (mfaGate) return mfaGate
  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response
  const { kind, id, status, reason } = parsed.data
  if (status === 'REJECTED' && !reason) return badRequest('reason is required to reject')
  const approved = status === 'APPROVED'
  const decided: Record<string, unknown> = { verificationStatus: status, verifiedAt: approved ? new Date() : null, verifiedBy: session.userId, rejectionReason: approved ? null : reason }

  // Resolve + state-check BEFORE any write.
  let userId: string
  if (kind === 'DELIVERY' || kind === 'ASHA') {
    const user = await db.user.findUnique({
      where: { id },
      select: {
        id: true, role: true, active: true,
        deliveryPartnerProfile: { select: { id: true } },
        ashaWorker: { select: { id: true, active: true } },
      },
    })
    const verdict = kind === 'DELIVERY'
      ? evaluateDeliveryVerifyTransition(user && { role: user.role, active: user.active, hasProfile: Boolean(user.deliveryPartnerProfile) })
      : evaluateAshaVerifyTransition(user && { role: user.role, active: user.active, hasProfile: Boolean(user.ashaWorker), profileActive: user.ashaWorker?.active })
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, verdict.status)
    userId = user!.id
    // Already-rejected stays rejected: inactive alone cannot tell pending
    // from rejected for these kinds, the audit row can.
    const priorRejection = await db.auditLog.findFirst({
      where: { action: 'REGISTRATION_REJECTED', resourceType: kind, resourceId: userId },
      select: { id: true },
    })
    if (priorRejection) {
      return fail({ code: 'ALREADY_DECIDED', message: 'This request was already rejected and cannot be changed here' }, 409)
    }
  } else {
    const licenceSelect = {
      userId: true, verificationStatus: true,
      licenceNumber: true, licenceExpiryDate: true, licenceDocumentUrl: true,
    } as const
    const entity = kind === 'PHARMACY'
      ? await db.pharmacy.findUnique({ where: { id }, select: { ...licenceSelect, drugLicenseNumber: true } })
      : kind === 'DOCTOR'
        ? await db.doctor.findUnique({ where: { id }, select: { ...licenceSelect, registrationNumber: true } })
        : await db.lab.findUnique({ where: { id }, select: { ...licenceSelect, licenseNumber: true } })
    const verdict = evaluateVerifyTransition(entity?.verificationStatus, status)
    if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, verdict.status)
    if (!entity?.userId) return fail({ code: 'REQUEST_NOT_FOUND', message: 'Registration request has no login account' }, 404)
    userId = entity.userId
    if (approved) {
      // Licence gate (security fix 2026-12-16): approval + login
      // activation require licence number + FUTURE expiry + document,
      // on record or supplied by the verifying admin in this request.
      const licence = evaluateLicenceApproval(mergeLicenceEvidence(entity as never, parsed.data))
      if (!licence.ok) return fail({ code: licence.code, message: licence.message }, 400)
      decided.licenceNumber = licence.licenceNumber
      decided.licenceExpiryDate = licence.licenceExpiryDate
      decided.licenceDocumentUrl = licence.licenceDocumentUrl
      if (kind === 'PHARMACY') decided.drugLicenseNumber = licence.licenceNumber
      if (kind === 'DOCTOR') decided.registrationNumber = licence.licenceNumber
      if (kind === 'LAB') decided.licenseNumber = licence.licenceNumber
    }
  }

  const KIND_ROLE = { PHARMACY: 'PHARMACY_ADMIN', DOCTOR: 'DOCTOR', LAB: 'LAB_ADMIN', DELIVERY: 'DELIVERY_PARTNER', ASHA: 'ASHA_WORKER' } as const
  try {
    await db.$transaction(async (tx) => {
      // updateMany with the PENDING guard keeps the transition atomic even
      // if two admins decide the same request at once: count!==1 means the
      // other admin won — abort instead of flipping the login's active
      // flag against the winning decision.
      let moved = 1
      if (kind === 'PHARMACY') moved = (await tx.pharmacy.updateMany({ where: { id, verificationStatus: 'PENDING' }, data: decided as never })).count
      if (kind === 'DOCTOR') moved = (await tx.doctor.updateMany({ where: { id, verificationStatus: 'PENDING' }, data: decided as never })).count
      if (kind === 'LAB') moved = (await tx.lab.updateMany({ where: { id, verificationStatus: 'PENDING' }, data: decided as never })).count
      if (kind === 'DELIVERY' || kind === 'ASHA') {
        // Pending delivery/ASHA = inactive partner; matching on
        // active:false is the atomic guard (approve flips it, reject
        // leaves it inactive but still takes the row lock).
        const role = kind === 'DELIVERY' ? 'DELIVERY_PARTNER' : 'ASHA_WORKER'
        moved = (await tx.user.updateMany({ where: { id: userId, role, active: false }, data: { active: approved } })).count
        if (moved === 1) {
          // Re-check rejection INSIDE the tx, after the user-row lock:
          // a concurrent reject that committed while this tx waited on
          // the lock is now visible, so approve-after-reject rolls back
          // instead of resurrecting a rejected login.
          const priorRejection = await tx.auditLog.findFirst({
            where: { action: 'REGISTRATION_REJECTED', resourceType: kind, resourceId: userId },
            select: { id: true },
          })
          if (priorRejection) throw new Error('ALREADY_DECIDED')
        }
        if (kind === 'ASHA' && moved === 1) {
          // Profile flips with the login: approve -> active:true,
          // reject -> stays active:false. Guarded on active:false so an
          // already-active profile aborts the whole decision.
          moved = (await tx.ashaWorker.updateMany({ where: { userId, active: false }, data: { active: approved } })).count
        }
      }
      if (moved !== 1) throw new Error('ALREADY_DECIDED')
      if (kind !== 'DELIVERY' && kind !== 'ASHA') {
        await tx.user.update({ where: { id: userId }, data: { active: approved } })
      }
      if (approved) {
        // Approve CREATES whatever login pieces a registration path may
        // have skipped (some legacy flows never wrote the UserRole row):
        // role row + grant, so universal login lands in the right panel.
        const roleRow = await tx.role.upsert({
          where: { name: KIND_ROLE[kind] },
          update: {},
          create: { name: KIND_ROLE[kind], description: KIND_ROLE[kind] },
        })
        await tx.userRole.upsert({
          where: { userId_roleId: { userId, roleId: roleRow.id } },
          update: {},
          create: { userId, roleId: roleRow.id },
        })
      }
      await tx.auditLog.create({
        data: {
          actorId: session.userId, actorRole: session.role,
          action: approved ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED',
          resourceType: kind, resourceId: id,
          metadata: JSON.stringify({ userId, ...(approved ? {} : { reason }) }),
        },
      })
    })
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_DECIDED') {
      return fail({ code: 'ALREADY_DECIDED', message: 'This request was already decided by another admin' }, 409)
    }
    throw err
  }
  return ok({ status, userId, active: approved, activated: approved })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
