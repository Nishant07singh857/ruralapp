import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { decryptSensitiveValue } from '@/lib/abdm'
import { createInsuranceProvider, isPolicyInForce } from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { safeProviderError } from '@/lib/api-error-envelope'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })

// POST /api/v1/insurance/policies/[id]/eligibility — ask the insurer/TPA.
// Fail closed: unconfigured provider => 503 and eligibility stays UNKNOWN
// (never guessed). Only a strict provider response updates the policy.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let policy: any
  try {
    policy = await dbx.insurancePolicy.findFirst({
      where: { id, patientId: session.patientId },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!policy) return notFound('Policy not found')
  if (!isPolicyInForce(policy)) {
    return badRequest('Policy is not in force (expired, cancelled, or not yet started)', 'POLICY_NOT_IN_FORCE')
  }

  let policyNumber: string
  try {
    policyNumber = decryptSensitiveValue(policy.policyNumberEnc)
  } catch {
    return fail({ code: 'ENCRYPTION_NOT_CONFIGURED', message: 'Secure storage is not configured on this server' }, 503)
  }

  let result
  try {
    result = await createInsuranceProvider().checkEligibility({
      insurerCode: policy.insurerCode,
      policyNumber,
      memberId: policy.memberId ?? null,
    })
  } catch (err: any) {
    log.error({ msg: '[insurance.eligibility] provider failed:', err: err })
    const safe = safeProviderError(err, {
      code: 'INSURANCE_PROVIDER_ERROR',
      message: 'Eligibility check failed. Please try again later.',
    })
    return fail({ code: safe.code, message: safe.message }, safe.status)
  }

  const eligibilityStatus = result.eligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE'
  await dbx.insurancePolicy.update({
    where: { id },
    data: {
      eligibilityStatus,
      eligibilityCheckedAt: new Date(),
      eligibilityRef: result.reference,
      // A successful eligibility response proves the policy exists with
      // the insurer; a NOT_ELIGIBLE answer does not prove the opposite
      // (waiting periods etc.), so verification is not downgraded.
      ...(result.eligible ? { verificationStatus: 'VERIFIED' } : {}),
      ...(result.sumInsuredPaise != null ? { sumInsuredPaise: BigInt(result.sumInsuredPaise) } : {}),
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_ELIGIBILITY_CHECKED',
      resourceType: 'InsurancePolicy', resourceId: id,
      metadata: JSON.stringify({ eligibilityStatus, reference: result.reference }),
    },
  }).catch(() => undefined)

  return ok({
    policyId: id,
    eligibilityStatus,
    reference: result.reference,
    sumInsuredPaise: result.sumInsuredPaise,
    validTo: result.validTo,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
