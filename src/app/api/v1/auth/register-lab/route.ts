import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { hashPassword } from '@/lib/auth'
import { z } from 'zod'
import { parseBody, emailSchema, passwordSchema, phoneStringSchema, pincodeSchema, shortTextSchema } from '@/lib/validation'
import { nablSubmissionBlockReason } from '@/lib/lab'
import { withRateLimit } from '@/lib/with-rate-limit'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  email: z.union([z.literal(''), emailSchema]).nullable().optional(),
  name: shortTextSchema.nullable().optional(),
  password: z.union([z.literal(''), passwordSchema]).nullable().optional(),
  ownerName: shortTextSchema.nullable().optional(),
  phone: z.union([z.literal(''), phoneStringSchema]).nullable().optional(),
  address: z.string().max(10000).nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
  city: shortTextSchema.nullable().optional(),
  state: shortTextSchema.nullable().optional(),
  licenceNumber: shortTextSchema.nullable().optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
  // NABL accreditation claim (optional). Columns pending schema (E-lab.md):
  // validated + audit-recorded as submitted, never shown as verified.
  nablNumber: shortTextSchema.nullable().optional(),
  nablValidUntil: z.union([z.string().max(64), z.number()]).nullable().optional(),
})


export const runtime = 'nodejs'

async function registerLabHandler(req: NextRequest) {
  try {
    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const { name, password, ownerName, phone, address, pincode, city, state } = body
    const email = (body.email || '').toString().toLowerCase().trim()

    if (!email || !password || !name) {
      return badRequest('Name, email, and password are required')
    }

    const nablBlock = nablSubmissionBlockReason({
      nablNumber: body.nablNumber,
      nablValidUntil: body.nablValidUntil,
    })
    if (nablBlock) return badRequest(nablBlock)
    const licenceNumber = (body.licenceNumber || '').toString().trim() || null
    const licenceExpiryDate = body.licenceExpiryDate ? new Date(body.licenceExpiryDate) : null
    if (licenceExpiryDate && Number.isNaN(licenceExpiryDate.getTime())) {
      return badRequest('licenceExpiryDate must be a valid date')
    }

    const existingUser = await db.user.findUnique({ where: { email } })
    if (existingUser) return badRequest('Email already registered')

    const hashed = await hashPassword(password)

    // Run in transaction: create User + UserRole + Lab
    const data = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: ownerName || name,
          phone,
          passwordHash: hashed,
          role: 'LAB_ADMIN' // legacy field
        }
      })

      // Enterprise RBAC
      const labRole = await tx.role.upsert({
        where: { name: 'LAB_ADMIN' },
        update: {},
        create: { name: 'LAB_ADMIN', description: 'Lab Administrator' }
      })

      await tx.userRole.create({
        data: { userId: user.id, roleId: labRole.id }
      })

      const lab = await tx.lab.create({
        data: {
          userId: user.id,
          name,
          ownerName: ownerName || user.name,
          address: address || '',
          pincode: pincode || '',
          city: city || null,
          state: state || null,
          licenceNumber,
          licenceExpiryDate,
          // Registration never self-approves: admin verification required
          // before the lab can receive orders (licence gate).
          verificationStatus: 'PENDING',
        }
      })

      return { user, lab }
    })

    const nablNumber = (body.nablNumber || '').toString().trim() || null
    if (nablNumber) {
      // No NABL columns yet — record the claim in the audit trail for the
      // admin verifier; do not present it as saved/verified anywhere.
      await db.auditLog.create({
        data: {
          actorId: data.user.id,
          actorRole: 'LAB_ADMIN',
          action: 'LAB_NABL_CLAIM_SUBMITTED',
          resourceType: 'Lab',
          resourceId: data.lab.id,
          metadata: JSON.stringify({ nablNumber, nablValidUntil: body.nablValidUntil, source: 'register' }),
        },
      }).catch(() => {})
    }

    return ok({
      message: 'Lab registered successfully',
      labId: data.lab.id,
      verificationStatus: 'PENDING',
      ...(nablNumber
        ? { nablSaved: false, nablNote: 'NABL claim recorded for admin verification; accreditation fields are pending schema migration' }
        : {}),
    })

  } catch (error: any) {
    console.error(error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}

export const POST = withRateLimit({ limit: 5, windowSec: 60, name: 'register-lab', failClosed: true }, registerLabHandler)
