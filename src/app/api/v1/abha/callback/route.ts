import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import { verifyCallbackSecret, canSetVerificationStatus } from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'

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
// Authenticated by ABDM_CALLBACK_SECRET (x-abdm-callback-secret header);
// unconfigured secret => 503, wrong secret => 401. NOTE for integrator:
// real ABDM callbacks also carry gateway signatures/JWTs — verify those
// per current NHA docs during onboarding, in addition to this secret.
export async function POST(req: NextRequest) {
  const expected = process.env.ABDM_CALLBACK_SECRET
  if (!expected?.trim()) {
    return fail({ code: 'CALLBACK_NOT_CONFIGURED', message: 'ABDM callback is not configured' }, 503)
  }
  if (!verifyCallbackSecret(req.headers.get('x-abdm-callback-secret'), expected)) {
    return fail({ code: 'UNAUTHORIZED', message: 'Invalid callback secret' }, 401)
  }

  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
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
    await dbx.patient.update({
      where: { id: patient.id },
      data: {
        abhaVerificationStatus: status,
        abhaVerifiedAt: status === 'VERIFIED' ? new Date() : null,
        abhaVerificationRef: verificationRef,
      },
    })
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
