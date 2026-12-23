import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { createAbdmGateway } from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { safeProviderError } from '@/lib/api-error-envelope'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

// POST /api/v1/abha/verify — start ABDM ownership verification for the
// linked ABHA. Fail closed: 503 ABDM_NOT_CONFIGURED until NHA onboarding
// + env exist, 503 ABDM_NOT_IMPLEMENTED until the approved auth flow is
// built. Verification completes ONLY via the gateway callback; this
// endpoint can never mark anything VERIFIED.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  // No-input action: absent/{} body only, malformed JSON is a clean 400.
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response

  let patient: any
  try {
    patient = await dbx.patient.findUnique({
      where: { id: session.patientId },
      select: { abhaNumberLast4: true, abhaAddress: true, abhaVerificationStatus: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'ABHA linking is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!patient || (!patient.abhaNumberLast4 && !patient.abhaAddress)) {
    return badRequest('Link your ABHA number/address before verification', 'ABHA_NOT_LINKED')
  }
  if (patient.abhaVerificationStatus === 'VERIFIED') {
    return ok({ verificationStatus: 'VERIFIED', alreadyVerified: true })
  }

  try {
    await createAbdmGateway().initiateLinkVerification(session.patientId)
    // Unreachable today (gateway throws until implemented); if a future
    // implementation returns, the status still stays PENDING until the
    // callback arrives.
    return ok({ verificationStatus: 'PENDING', initiated: true })
  } catch (err: any) {
    // Provider/config detail (e.g. missing env names) never reaches the
    // patient; code + status are preserved, message is ours.
    log.error({ msg: '[abha.verify] gateway failed:', err: err })
    const safe = safeProviderError(err, {
      code: 'ABDM_GATEWAY_ERROR',
      message: 'ABHA verification could not be started right now. Please try again later.',
    })
    return fail({ code: safe.code, message: safe.message }, safe.status)
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
