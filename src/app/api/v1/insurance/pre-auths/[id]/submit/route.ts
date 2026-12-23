import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { decryptSensitiveValue } from '@/lib/abdm'
import {
  createInsuranceProvider, assertPreAuthTransition, InsuranceTransitionError,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { safeProviderError } from '@/lib/api-error-envelope'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })

// POST /api/v1/insurance/pre-auths/[id]/submit — send DRAFT/QUERIED
// pre-auth to the TPA. Fail closed: unconfigured provider => 503 and the
// pre-auth stays exactly where it was. SUBMITTED is set only with a real
// insurer reference from the provider response.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let preAuth: any
  try {
    preAuth = await dbx.insurancePreAuth.findFirst({
      where: { id, patientId: session.patientId },
      include: { policy: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!preAuth) return notFound('Pre-auth not found')

  try {
    assertPreAuthTransition(preAuth.status, 'SUBMITTED')
  } catch (err) {
    if (err instanceof InsuranceTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  let policyNumber: string
  try {
    policyNumber = decryptSensitiveValue(preAuth.policy.policyNumberEnc)
  } catch {
    return fail({ code: 'ENCRYPTION_NOT_CONFIGURED', message: 'Secure storage is not configured on this server' }, 503)
  }

  let result
  try {
    result = await createInsuranceProvider().submitPreAuth({
      insurerCode: preAuth.policy.insurerCode,
      policyNumber,
      estimatedAmountPaise: Number(preAuth.estimatedAmountPaise),
      treatmentSummary: preAuth.treatmentSummary,
      diagnosisCode: preAuth.diagnosisCode ?? null,
    })
  } catch (err: any) {
    log.error({ msg: '[insurance.pre-auths.submit] provider failed:', err: err })
    const safe = safeProviderError(err, {
      code: 'INSURANCE_PROVIDER_ERROR',
      message: 'Pre-auth submission failed. Please try again later.',
    })
    return fail({ code: safe.code, message: safe.message }, safe.status)
  }

  const from = preAuth.status
  await dbx.insurancePreAuth.update({
    where: { id },
    data: { status: 'SUBMITTED', insurerRef: result.reference, submittedAt: new Date(), queryText: null },
  })
  await dbx.insuranceStatusHistory.create({
    data: {
      entityType: 'PREAUTH', entityId: id, fromStatus: from, toStatus: 'SUBMITTED',
      actorId: session.userId, actorRole: session.role, source: 'PATIENT',
      note: `Insurer ref ${result.reference}`,
    },
  }).catch(() => undefined)
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_PREAUTH_SUBMITTED',
      resourceType: 'InsurancePreAuth', resourceId: id,
      metadata: JSON.stringify({ insurerRef: result.reference }),
    },
  }).catch(() => undefined)

  return ok({ id, status: 'SUBMITTED', insurerRef: result.reference })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
