import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { requireSession } from '@/lib/api'
import { getAbdmConfig, isEncryptionConfigured, maskAbhaFromLast4 } from '@/lib/abdm'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

// GET /api/v1/abha — patient's ABHA link status (masked only, never the
// full number). Honest states: available=false until the schema proposal
// is migrated; gatewayConfigured=false until NHA onboarding + env are done.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const config = getAbdmConfig()
  const base = {
    gatewayConfigured: config.configured,
    callbackConfigured: config.callbackConfigured,
    encryptionConfigured: isEncryptionConfigured(),
  }

  let patient: any
  try {
    patient = await dbx.patient.findUnique({
      where: { id: session.patientId },
      select: {
        abhaNumberLast4: true, abhaAddress: true, abhaLinkedAt: true,
        abhaVerificationStatus: true, abhaVerifiedAt: true,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return ok({ ...base, available: false, linked: false, reason: 'SCHEMA_PENDING' })
    }
    throw err
  }
  if (!patient) return badRequest('Patient not found')

  const linked = Boolean(patient.abhaNumberLast4 || patient.abhaAddress)
  return ok({
    ...base,
    available: true,
    linked,
    abhaNumberMasked: patient.abhaNumberLast4 ? maskAbhaFromLast4(patient.abhaNumberLast4) : null,
    abhaAddress: patient.abhaAddress ?? null,
    linkedAt: patient.abhaLinkedAt ?? null,
    // PENDING means recorded locally, NOT verified by ABDM. Only a gateway
    // callback can move this to VERIFIED (see ../callback/route.ts).
    verificationStatus: linked ? (patient.abhaVerificationStatus ?? 'PENDING') : null,
    verifiedAt: patient.abhaVerifiedAt ?? null,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
