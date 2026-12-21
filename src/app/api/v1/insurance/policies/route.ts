import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import {
  encryptSensitiveValue, hashSensitiveValue, isEncryptionConfigured,
} from '@/lib/abdm'
import {
  getInsuranceConfig, effectivePolicyStatus, maskPolicyNumber, policyLast4,
  POLICY_TYPES,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

function serializePolicy(p: any) {
  return {
    id: p.id,
    insurerCode: p.insurerCode,
    insurerName: p.insurerName,
    tpaCode: p.tpaCode ?? null,
    policyNumberMasked: maskPolicyNumber(p.policyNumberLast4),
    planName: p.planName ?? null,
    policyType: p.policyType,
    memberId: p.memberId ?? null,
    sumInsuredPaise: p.sumInsuredPaise != null ? Number(p.sumInsuredPaise) : null,
    validFrom: p.validFrom,
    validTo: p.validTo,
    status: effectivePolicyStatus(p),
    // UNVERIFIED until an eligibility check with the insurer succeeds.
    verificationStatus: p.verificationStatus,
    eligibilityStatus: p.eligibilityStatus,
    eligibilityCheckedAt: p.eligibilityCheckedAt ?? null,
    createdAt: p.createdAt,
  }
}

function schemaPending() {
  return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
}

// GET /api/v1/insurance/policies — patient's policies (masked numbers).
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  try {
    const items = await dbx.insurancePolicy.findMany({
      where: { patientId: session.patientId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
    const config = getInsuranceConfig()
    return ok({
      items: items.map(serializePolicy),
      providerConfigured: config.configured,
      provider: config.provider,
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
}

const postBodySchema = z.object({
  insurerCode: z.string().trim().min(1).max(64),
  insurerName: z.string().trim().min(1).max(200),
  tpaCode: z.string().trim().max(64).optional(),
  policyNumber: z.string().trim().min(4).max(64),
  planName: z.string().trim().max(200).optional(),
  policyType: z.enum(POLICY_TYPES).default('INDIVIDUAL'),
  memberId: z.string().trim().max(64).optional(),
  sumInsuredPaise: z.number().int().positive().max(1_000_000_000).optional(),
  validFrom: z.string().max(64),
  validTo: z.string().max(64),
})

// POST /api/v1/insurance/policies — record a policy. Number stored
// encrypted; verificationStatus starts UNVERIFIED and eligibility UNKNOWN
// — recording a policy never claims the insurer confirmed it.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  const validFrom = new Date(body.validFrom)
  const validTo = new Date(body.validTo)
  if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime())) {
    return badRequest('Invalid validFrom/validTo date')
  }
  if (validFrom > validTo) return badRequest('validFrom must be before validTo')

  if (!isEncryptionConfigured()) {
    return fail(
      { code: 'ENCRYPTION_NOT_CONFIGURED', message: 'Secure storage for policy numbers is not configured on this server' },
      503,
    )
  }

  const normalizedNumber = body.policyNumber.replace(/[\s-]/g, '').toUpperCase()
  const hash = hashSensitiveValue(normalizedNumber, 'insurance-policy')

  let policy: any
  try {
    const clash = await dbx.insurancePolicy.findFirst({
      where: { patientId: session.patientId, policyNumberHash: hash, status: 'ACTIVE' },
      select: { id: true },
    })
    if (clash) {
      return fail({ code: 'POLICY_ALREADY_EXISTS', message: 'This policy is already on your account' }, 409)
    }
    policy = await dbx.insurancePolicy.create({
      data: {
        patientId: session.patientId,
        insurerCode: body.insurerCode,
        insurerName: body.insurerName,
        tpaCode: body.tpaCode ?? null,
        policyNumberEnc: encryptSensitiveValue(normalizedNumber),
        policyNumberHash: hash,
        policyNumberLast4: policyLast4(normalizedNumber),
        planName: body.planName ?? null,
        policyType: body.policyType,
        memberId: body.memberId ?? null,
        sumInsuredPaise: body.sumInsuredPaise != null ? BigInt(body.sumInsuredPaise) : null,
        validFrom, validTo,
        status: 'ACTIVE',
        verificationStatus: 'UNVERIFIED',
        eligibilityStatus: 'UNKNOWN',
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_POLICY_ADDED',
      resourceType: 'InsurancePolicy', resourceId: policy.id,
      metadata: JSON.stringify({
        insurerCode: body.insurerCode,
        policyNumberMasked: maskPolicyNumber(policy.policyNumberLast4),
      }),
    },
  }).catch(() => undefined)

  return ok({ policy: serializePolicy(policy) }, 201)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
