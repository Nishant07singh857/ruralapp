import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { createAbdmGateway } from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

// POST /api/v1/abha/verify — start ABDM ownership verification for the
// linked ABHA. Fail closed: 503 ABDM_NOT_CONFIGURED until NHA onboarding
// + env exist, 503 ABDM_NOT_IMPLEMENTED until the approved auth flow is
// built. Verification completes ONLY via the gateway callback; this
// endpoint can never mark anything VERIFIED.
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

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
    const status = typeof err?.status === 'number' ? err.status : 502
    return fail(
      { code: err?.code || 'ABDM_GATEWAY_ERROR', message: err?.message || 'ABDM verification could not be started' },
      status,
    )
  }
}
