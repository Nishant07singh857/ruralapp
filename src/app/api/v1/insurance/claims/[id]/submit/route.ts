import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { decryptSensitiveValue } from '@/lib/abdm'
import {
  createInsuranceProvider, assertClaimTransition, InsuranceTransitionError,
  checklistStatus, hasPreAuthApproval, validateClaimCreation,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { safeProviderError } from '@/lib/api-error-envelope'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })

// POST /api/v1/insurance/claims/[id]/submit — send DRAFT claim to the TPA.
// Requires a complete document checklist. Fail closed: unconfigured
// provider => 503 and the claim stays DRAFT. SUBMITTED is set only with
// a real insurer claim reference from the provider response.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let claim: any
  try {
    claim = await dbx.insuranceClaim.findFirst({
      where: { id, patientId: session.patientId },
      include: { policy: true, documents: true, preAuth: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!claim) return notFound('Claim not found')

  try {
    assertClaimTransition(claim.status, 'SUBMITTED')
  } catch (err) {
    if (err instanceof InsuranceTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  // Re-validate at submission: a draft created before a policy expired /
  // pre-auth was rejected / sum insured was consumed must not go to the TPA.
  let otherClaims: any[] = []
  try {
    otherClaims = await dbx.insuranceClaim.findMany({
      where: { policyId: claim.policyId, patientId: session.patientId, id: { not: claim.id } },
      select: {
        id: true, claimType: true, serviceType: true, status: true,
        claimedAmountPaise: true, approvedAmountPaise: true, preAuthId: true,
        orderId: true, appointmentId: true, labOrderId: true, createdAt: true,
      },
      take: 500,
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  const guardError = validateClaimCreation({
    candidate: {
      claimType: claim.claimType, serviceType: claim.serviceType,
      claimedAmountPaise: Number(claim.claimedAmountPaise),
      patientId: session.patientId, policyId: claim.policyId,
      preAuthId: claim.preAuthId ?? null, orderId: claim.orderId ?? null,
      appointmentId: claim.appointmentId ?? null, labOrderId: claim.labOrderId ?? null,
    },
    policy: claim.policy,
    preAuth: claim.preAuth,
    existingClaims: otherClaims.map((c: any) => ({ ...c, claimedAmountPaise: Number(c.claimedAmountPaise) })),
  })
  if (guardError) return badRequest(guardError.message, guardError.code)

  const checklist = checklistStatus(
    {
      claimType: claim.claimType, serviceType: claim.serviceType,
      hasPreAuthApproval: hasPreAuthApproval(claim.preAuth),
    },
    (claim.documents ?? []).map((d: any) => d.docType),
  )
  if (!checklist.complete) {
    return fail(
      {
        code: 'DOCUMENTS_INCOMPLETE',
        message: `Missing required documents: ${checklist.missing.join(', ')}`,
        details: { missing: checklist.missing },
      },
      400,
    )
  }

  let policyNumber: string
  try {
    policyNumber = decryptSensitiveValue(claim.policy.policyNumberEnc)
  } catch {
    return fail({ code: 'ENCRYPTION_NOT_CONFIGURED', message: 'Secure storage is not configured on this server' }, 503)
  }

  let result
  try {
    result = await createInsuranceProvider().submitClaim({
      insurerCode: claim.policy.insurerCode,
      policyNumber,
      claimedAmountPaise: Number(claim.claimedAmountPaise),
      claimType: claim.claimType,
      preAuthReference: claim.preAuth?.insurerRef ?? null,
    })
  } catch (err: any) {
    log.error({ msg: '[insurance.claims.submit] provider failed:', err: err })
    const safe = safeProviderError(err, {
      code: 'INSURANCE_PROVIDER_ERROR',
      message: 'Claim submission failed. Please try again later.',
    })
    return fail({ code: safe.code, message: safe.message }, safe.status)
  }

  await dbx.insuranceClaim.update({
    where: { id },
    data: { status: 'SUBMITTED', insurerClaimRef: result.reference, submittedAt: new Date() },
  })
  await dbx.insuranceStatusHistory.create({
    data: {
      entityType: 'CLAIM', entityId: id, fromStatus: claim.status, toStatus: 'SUBMITTED',
      actorId: session.userId, actorRole: session.role, source: 'PATIENT',
      note: `Insurer claim ref ${result.reference}`,
    },
  }).catch(() => undefined)
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_CLAIM_SUBMITTED',
      resourceType: 'InsuranceClaim', resourceId: id,
      metadata: JSON.stringify({ insurerClaimRef: result.reference }),
    },
  }).catch(() => undefined)

  return ok({ id, status: 'SUBMITTED', insurerClaimRef: result.reference })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
