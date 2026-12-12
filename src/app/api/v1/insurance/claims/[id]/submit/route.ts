import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { decryptSensitiveValue } from '@/lib/abdm'
import {
  createInsuranceProvider, assertClaimTransition, InsuranceTransitionError,
  checklistStatus,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })

// POST /api/v1/insurance/claims/[id]/submit — send DRAFT claim to the TPA.
// Requires a complete document checklist. Fail closed: unconfigured
// provider => 503 and the claim stays DRAFT. SUBMITTED is set only with
// a real insurer claim reference from the provider response.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let claim: any
  try {
    claim = await dbx.insuranceClaim.findFirst({
      where: { id, patientId: session.patientId },
      include: { policy: true, documents: true, preAuth: { select: { insurerRef: true } } },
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

  const checklist = checklistStatus(
    {
      claimType: claim.claimType, serviceType: claim.serviceType,
      hasPreAuthApproval: Boolean(claim.preAuthId),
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
    const status = typeof err?.status === 'number' ? err.status : 502
    return fail(
      { code: err?.code || 'INSURANCE_PROVIDER_ERROR', message: err?.message || 'Claim submission failed' },
      status,
    )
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
