import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import {
  createAbdmGateway, effectiveConsentStatus, isConsentUsable, canRequestAbdmConsent,
  ABDM_PURPOSE_CODES, ABDM_HI_TYPES,
} from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { safeProviderError } from '@/lib/api-error-envelope'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

function schemaPending() {
  return fail({ code: 'SCHEMA_PENDING', message: 'ABDM consent is not available yet (database update pending)' }, 503)
}

function serializeArtefact(a: any) {
  return {
    id: a.id,
    direction: a.direction,
    status: effectiveConsentStatus(a),
    storedStatus: a.status,
    usable: isConsentUsable(a),
    purposeCode: a.purposeCode,
    purposeText: a.purposeText,
    hiTypes: safeJsonArray(a.hiTypes),
    dateRangeFrom: a.dateRangeFrom,
    dateRangeTo: a.dateRangeTo,
    expiryAt: a.expiryAt,
    artefactId: a.artefactId ?? null,
    requestId: a.requestId,
    grantedAt: a.grantedAt ?? null,
    revokedAt: a.revokedAt ?? null,
    createdAt: a.createdAt,
  }
}

function safeJsonArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String)
  try {
    const parsed = JSON.parse(String(v ?? '[]'))
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

// GET /api/v1/abha/consents — patient's ABDM consent artefacts.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  try {
    const items = await dbx.abdmConsentArtefact.findMany({
      where: { patientId: session.patientId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    return ok({
      items: items.map(serializeArtefact),
      gatewayConfigured: createAbdmGateway().config.configured,
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
}

const postBodySchema = z.object({
  purposeCode: z.enum(ABDM_PURPOSE_CODES),
  purposeText: z.string().trim().min(3).max(300),
  hiTypes: z.array(z.enum(ABDM_HI_TYPES)).min(1).max(7),
  dateRangeFrom: z.string().max(64),
  dateRangeTo: z.string().max(64),
  expiryAt: z.string().max(64),
  requesterName: z.string().trim().min(1).max(200),
  requesterIdentifierType: z.string().trim().min(1).max(64),
  requesterIdentifierValue: z.string().trim().min(1).max(128),
})

// POST /api/v1/abha/consents — HIU consent request via the ABDM gateway.
// Fail closed: unconfigured gateway => 503 and NO local row (a consent
// request that never reached the consent manager must not look real).
// A 201 here means REQUESTED only; GRANTED/DENIED arrives via callback.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  const dateRangeFrom = new Date(body.dateRangeFrom)
  const dateRangeTo = new Date(body.dateRangeTo)
  const expiryAt = new Date(body.expiryAt)
  if ([dateRangeFrom, dateRangeTo, expiryAt].some((d) => Number.isNaN(d.getTime()))) {
    return badRequest('Invalid date in consent request')
  }
  if (dateRangeFrom > dateRangeTo) return badRequest('dateRangeFrom must be before dateRangeTo')
  if (expiryAt.getTime() <= Date.now()) return badRequest('expiryAt must be in the future')

  let patient: any
  try {
    patient = await dbx.patient.findUnique({
      where: { id: session.patientId },
      select: { abhaAddress: true, abhaVerificationStatus: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
  // Consent only on a gateway-VERIFIED ABHA — a locally recorded
  // (PENDING) address proves nothing about ownership.
  const consentGate = canRequestAbdmConsent(patient)
  if (!consentGate.ok) {
    return fail({ code: consentGate.code, message: consentGate.message }, consentGate.code === 'ABHA_NOT_VERIFIED' ? 403 : 400)
  }

  const gateway = createAbdmGateway()
  let requestId: string
  try {
    ;({ requestId } = await gateway.initiateConsentRequest({
      patientAbhaAddress: patient.abhaAddress,
      purposeCode: body.purposeCode,
      purposeText: body.purposeText,
      hiTypes: body.hiTypes,
      dateRangeFrom, dateRangeTo, expiryAt,
      requesterName: body.requesterName,
      requesterIdentifierType: body.requesterIdentifierType,
      requesterIdentifierValue: body.requesterIdentifierValue,
    }))
  } catch (err: any) {
    log.error({ msg: '[abha.consents] gateway failed:', err: err })
    const safe = safeProviderError(err, {
      code: 'ABDM_GATEWAY_ERROR',
      message: 'Consent request could not be sent right now. Please try again later.',
    })
    return fail({ code: safe.code, message: safe.message }, safe.status)
  }

  let artefact: any
  try {
    artefact = await dbx.abdmConsentArtefact.create({
      data: {
        patientId: session.patientId,
        direction: 'HIU',
        status: 'REQUESTED',
        requestId,
        purposeCode: body.purposeCode,
        purposeText: body.purposeText,
        hiTypes: JSON.stringify(body.hiTypes),
        dateRangeFrom, dateRangeTo, expiryAt,
        requesterName: body.requesterName,
        hiuId: gateway.config.hiuId,
      },
    })
    await dbx.abdmConsentEvent.create({
      data: {
        artefactId: artefact.id, fromStatus: null, toStatus: 'REQUESTED',
        actorId: session.userId, actorRole: session.role,
        metadata: JSON.stringify({ requestId }),
      },
    }).catch(() => undefined)
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'ABDM_CONSENT_REQUESTED',
      resourceType: 'AbdmConsentArtefact', resourceId: artefact.id,
      metadata: JSON.stringify({ purposeCode: body.purposeCode, hiTypes: body.hiTypes }),
    },
  }).catch(() => undefined)

  return ok({ artefact: serializeArtefact(artefact) }, 201)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
