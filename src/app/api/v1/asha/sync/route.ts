// POST /api/v1/asha/sync — offline queue ka sync.
// { visits: [...], referrals: [...] } har item clientId par idempotent.
// Ek item fail ho to baaki nahi rukte; jawab:
// { syncedVisits: [{clientId,id,result,created}], syncedReferrals: [...],
//   errors: [{ clientId, kind: 'visit'|'referral', code }] }
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ok } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import {
  auditAsha,
  createReferralIdempotent,
  createVisitIdempotent,
  referralBodySchema,
  requireAshaWorker,
  visitBodySchema,
} from '../_shared'
import { dedupeByClientId } from '@/lib/asha'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const bodySchema = z.object({
  visits: z.array(visitBodySchema).max(200).default([]),
  referrals: z.array(referralBodySchema).max(200).default([]),
})

async function POSTHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response

  const syncedVisits: { clientId: string; id: string; result: string; created: boolean }[] = []
  const syncedReferrals: { clientId: string; id: string; status: string; created: boolean }[] = []
  const errors: { clientId: string; kind: 'visit' | 'referral'; code: string }[] = []

  // Visits pehle: referral kisi isi-batch visit ko visitId se jod sakta
  // hai to phone pehle visit sync karke server id le, phir referral bheje.
  for (const item of dedupeByClientId(parsed.data.visits)) {
    try {
      const { visit, created } = await createVisitIdempotent(gate.worker, item)
      syncedVisits.push({ clientId: item.clientId, id: visit.id, result: visit.result, created })
    } catch (e: any) {
      errors.push({ clientId: item.clientId, kind: 'visit', code: e?.message ?? 'SYNC_FAILED' })
    }
  }

  for (const item of dedupeByClientId(parsed.data.referrals)) {
    try {
      const { referral, created } = await createReferralIdempotent(gate.worker, gate.session.userId, item)
      syncedReferrals.push({ clientId: item.clientId, id: referral.id, status: referral.status, created })
    } catch (e: any) {
      errors.push({ clientId: item.clientId, kind: 'referral', code: e?.message ?? 'SYNC_FAILED' })
    }
  }

  await auditAsha(gate.session, 'ASHA_SYNC', 'AshaWorker', gate.worker.id, {
    visits: syncedVisits.length,
    referrals: syncedReferrals.length,
    errors: errors.length,
  })

  return ok({ syncedVisits, syncedReferrals, errors })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
