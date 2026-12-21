// POST /api/v1/asha/visits — visit record karo.
// Member apne parivaar ka verify hota hai, nateeja server
// evaluateDanger se banta hai, clientId idempotent hai (offline sync
// dobara aaye to wahi visit, duplicate nahi).
import { NextRequest } from 'next/server'
import { ok, fail, notFound } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import { auditAsha, createVisitIdempotent, requireAshaWorker, visitBodySchema } from '../_shared'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

async function POSTHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const parsed = await parseBody(req, visitBodySchema)
  if (!parsed.ok) return parsed.response

  try {
    const { visit, created } = await createVisitIdempotent(gate.worker, parsed.data)
    if (created) {
      await auditAsha(gate.session, 'ASHA_VISIT_RECORDED', 'AshaVisit', visit.id, {
        memberId: visit.memberId,
        visitType: visit.visitType,
        result: visit.result,
      })
    }
    return ok({ visit, created }, created ? 201 : 200)
  } catch (e: any) {
    if (e?.message === 'MEMBER_NOT_FOUND') return notFound('Sadasya nahi mila')
    if (e?.message === 'CLIENT_ID_CONFLICT') {
      return fail({ code: 'CLIENT_ID_CONFLICT', message: 'Ye clientId kisi aur record par hai.' }, 409)
    }
    throw e
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
