import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import {
  validateAbhaNumber, validateAbhaAddress, abhaLast4, maskAbhaFromLast4,
  encryptSensitiveValue, hashSensitiveValue, isEncryptionConfigured,
  getAbdmConfig, canSetVerificationStatus,
} from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const postBodySchema = z.object({
  abhaNumber: z.string().trim().max(32).optional(),
  abhaAddress: z.string().trim().max(96).optional(),
})

function schemaPending() {
  return fail(
    { code: 'SCHEMA_PENDING', message: 'ABHA linking is not available yet (database update pending)' },
    503,
  )
}

// POST /api/v1/abha/link — record the patient's own ABHA number/address.
// Stored encrypted, status PENDING. This is NOT verification: only an
// authenticated ABDM gateway callback can set VERIFIED. Re-linking
// replaces the previous link wholesale and resets verification.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const { abhaNumber, abhaAddress } = parsed.data
  if (!abhaNumber && !abhaAddress) {
    return badRequest('Provide abhaNumber and/or abhaAddress')
  }
  // Defence in depth: the status we are about to write must be writable
  // by this source (PENDING from PATIENT_LINK only).
  if (!canSetVerificationStatus('PENDING', 'PATIENT_LINK')) {
    return fail({ code: 'FORBIDDEN', message: 'Cannot set verification status' }, 403)
  }

  let numberFields: Record<string, unknown> = {
    abhaNumberEnc: null, abhaNumberHash: null, abhaNumberLast4: null,
  }
  let masked: string | null = null
  if (abhaNumber) {
    const v = validateAbhaNumber(abhaNumber)
    if (!v.valid || !v.normalized) return badRequest(v.errors[0] || 'Invalid ABHA number')
    if (!isEncryptionConfigured()) {
      // Fail closed: never store an ABHA number in plaintext.
      return fail(
        { code: 'ENCRYPTION_NOT_CONFIGURED', message: 'Secure storage for ABHA numbers is not configured on this server' },
        503,
      )
    }
    const hash = hashSensitiveValue(v.normalized, 'abha-number')
    try {
      const clash = await dbx.patient.findFirst({
        where: { abhaNumberHash: hash, NOT: { id: session.patientId } },
        select: { id: true },
      })
      if (clash) {
        return fail(
          { code: 'ABHA_ALREADY_LINKED', message: 'This ABHA number is already linked to another account' },
          409,
        )
      }
    } catch (err) {
      if (isSchemaPendingError(err)) return schemaPending()
      throw err
    }
    numberFields = {
      abhaNumberEnc: encryptSensitiveValue(v.normalized),
      abhaNumberHash: hash,
      abhaNumberLast4: abhaLast4(v.normalized),
    }
    masked = maskAbhaFromLast4(abhaLast4(v.normalized))
  }

  let normalizedAddress: string | null = null
  if (abhaAddress) {
    const v = validateAbhaAddress(abhaAddress)
    if (!v.valid || !v.normalized) return badRequest(v.errors[0] || 'Invalid ABHA address')
    normalizedAddress = v.normalized
    try {
      const clash = await dbx.patient.findFirst({
        where: { abhaAddress: normalizedAddress, NOT: { id: session.patientId } },
        select: { id: true },
      })
      if (clash) {
        return fail(
          { code: 'ABHA_ALREADY_LINKED', message: 'This ABHA address is already linked to another account' },
          409,
        )
      }
    } catch (err) {
      if (isSchemaPendingError(err)) return schemaPending()
      throw err
    }
  }

  try {
    await dbx.patient.update({
      where: { id: session.patientId },
      data: {
        ...numberFields,
        abhaAddress: normalizedAddress,
        abhaLinkedAt: new Date(),
        abhaVerificationStatus: 'PENDING',
        abhaVerifiedAt: null,
        abhaVerificationRef: null,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'ABHA_LINKED',
      resourceType: 'Patient', resourceId: session.patientId,
      // Masked only — the full number never enters logs/audit.
      metadata: JSON.stringify({ abhaNumberMasked: masked, abhaAddress: normalizedAddress }),
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  }).catch(() => undefined)

  return ok({
    linked: true,
    abhaNumberMasked: masked,
    abhaAddress: normalizedAddress,
    verificationStatus: 'PENDING',
    gatewayConfigured: getAbdmConfig().configured,
  })
}

// DELETE /api/v1/abha/link — unlink: clears every ABHA field. Idempotent.
async function DELETEHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  try {
    await dbx.patient.update({
      where: { id: session.patientId },
      data: {
        abhaNumberEnc: null, abhaNumberHash: null, abhaNumberLast4: null,
        abhaAddress: null, abhaLinkedAt: null, abhaVerificationStatus: null,
        abhaVerifiedAt: null, abhaVerificationRef: null,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'ABHA_UNLINKED',
      resourceType: 'Patient', resourceId: session.patientId,
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  }).catch(() => undefined)

  return ok({ linked: false })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
export const DELETE = withApiErrorEnvelope(DELETEHandler)
