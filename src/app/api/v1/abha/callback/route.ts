import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { z } from 'zod'
import { canSetVerificationStatus } from '@/lib/abdm'
import { authenticateAbdmCallback, parseCallbackJson } from '@/lib/abdm-callback'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const bodySchema = z.object({
  // Patient is identified by ABHA address (preferred) or patientId; the
  // shared secret is what authenticates the gateway, not these fields.
  abhaAddress: z.string().trim().max(96).optional(),
  patientId: z.string().trim().max(128).optional(),
  status: z.enum(['VERIFIED', 'FAILED']),
  verificationRef: z.string().trim().min(1).max(256),
})

// POST /api/v1/abha/callback — ABDM gateway verification result.
// This is the ONLY path that may set abhaVerificationStatus=VERIFIED.
// Authenticated by ABDM_CALLBACK_SECRET + fresh x-abdm-timestamp +
// single-use x-abdm-nonce (claimed before any state change; replay =
// 409, stale = 401), plus HMAC x-abdm-signature when
// ABDM_CALLBACK_SIGNING_SECRET is configured. No NHA gateway JWT spec/env
// exists in code yet — that verification must be added at onboarding.
async function POSTHandler(req: NextRequest) {
  const auth = await authenticateAbdmCallback(req, 'verification')
  if (!auth.ok) return auth.response

  const parsed = bodySchema.safeParse(parseCallbackJson(auth.rawBody))
  if (!parsed.success) return badRequest('Invalid callback payload')
  const { abhaAddress, patientId, status, verificationRef } = parsed.data
  if (!abhaAddress && !patientId) return badRequest('abhaAddress or patientId required')
  if (!canSetVerificationStatus(status, 'GATEWAY_CALLBACK')) {
    return fail({ code: 'FORBIDDEN', message: 'Status cannot be set from this source' }, 403)
  }

  let patient: any
  try {
    patient = await dbx.patient.findFirst({
      where: abhaAddress
        ? { abhaAddress: abhaAddress.toLowerCase() }
        : { id: patientId },
      select: { id: true, abhaVerificationStatus: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'ABHA schema not migrated yet' }, 503)
    }
    throw err
  }
  if (!patient) return fail({ code: 'NOT_FOUND', message: 'No linked patient matches this callback' }, 404)

  // Idempotent replay of the same result is fine; flipping VERIFIED ->
  // FAILED for the same link is not accepted silently.
  if (patient.abhaVerificationStatus === 'VERIFIED' && status === 'FAILED') {
    return fail(
      { code: 'VERIFICATION_CONFLICT', message: 'ABHA already VERIFIED; refusing to downgrade via callback' },
      409,
    )
  }

  try {
    const applied = await dbx.patient.updateMany({
      where: status === 'FAILED'
        ? { id: patient.id, NOT: { abhaVerificationStatus: 'VERIFIED' } }
        : { id: patient.id },
      data: {
        abhaVerificationStatus: status,
        abhaVerifiedAt: status === 'VERIFIED' ? new Date() : null,
        abhaVerificationRef: verificationRef,
      },
    })
    if (applied.count !== 1) {
      return fail(
        { code: 'VERIFICATION_CONFLICT', message: 'ABHA verification state changed concurrently; refusing to apply callback' },
        409,
      )
    }
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'ABHA schema not migrated yet' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: null, actorRole: 'ABDM_GATEWAY',
      action: status === 'VERIFIED' ? 'ABHA_VERIFIED' : 'ABHA_VERIFICATION_FAILED',
      resourceType: 'Patient', resourceId: patient.id,
      metadata: JSON.stringify({ verificationRef }),
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  }).catch(() => undefined)

  return ok({ patientId: patient.id, verificationStatus: status })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
