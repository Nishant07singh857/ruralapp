import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, unauthorized, requireSession } from '@/lib/api'
import { parseBody, idSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { AI_OPS_KINDS, applyDecision, roleAllowedForKind, type DraftStatus } from '@/lib/ai-ops'
import { escalateToHuman, writeDecisionAudit, type AiOpsDb } from '@/lib/ai-ops/server'

export const runtime = 'nodejs'

// Human decision on a draft. APPROVE records the decision only — the human
// performs the real action in the existing flow (send response, sign Rx,
// approve settlement...). This endpoint never sends/dispenses/prescribes/
// pays. ESCALATE creates a human support ticket with minimised context.
// UNDO marks the draft undone (drafts have no side effects to roll back).
const bodySchema = z.object({
  kind: z.enum(AI_OPS_KINDS),
  decision: z.enum(['APPROVE', 'REJECT', 'ESCALATE', 'UNDO']),
  currentStatus: z.enum(['DRAFT', 'APPROVED', 'REJECTED', 'ESCALATED', 'UNDONE']).optional(),
  resourceId: idSchema.nullable().optional(),
  orderId: idSchema.nullable().optional(),
  category: z.enum(['ORDER', 'PHARMACY', 'DOCTOR', 'PAYMENT', 'DELIVERY', 'ACCOUNT', 'PRESCRIPTION', 'REFUND']).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  contextSummary: z.string().trim().max(500).optional(),
})

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const { kind, decision, resourceId, orderId, category, priority, contextSummary } = parsed.data
  if (!roleAllowedForKind(kind, session.role)) return forbidden(`Role ${session.role} cannot decide ${kind}`)

  const transition = applyDecision({ status: (parsed.data.currentStatus ?? 'DRAFT') as DraftStatus, kind }, decision)
  if (!transition.ok) return badRequest(transition.message, transition.code)

  const aiDb = db as unknown as AiOpsDb
  let ticketId: string | null = null
  if (decision === 'ESCALATE') {
    const esc = await escalateToHuman(aiDb, {
      actor: { userId: session.userId, role: session.role },
      kind, category, priority,
      subject: `AI ops escalation (${kind})`,
      contextSummary: contextSummary ?? `kind=${kind}; resource=${resourceId ?? 'none'}`,
      orderId: orderId ?? null,
    })
    ticketId = esc.ticketId
  }
  const auditWritten = await writeDecisionAudit(aiDb, {
    kind, decision, resourceId: resourceId ?? null,
    actor: { userId: session.userId, role: session.role }, ticketId,
  })
  return ok({
    kind, decision, status: transition.status, ticketId, auditWritten,
    executed: false,
    note: decision === 'APPROVE'
      ? 'Decision recorded. Perform the real action in the existing flow — AI ops does not execute it.'
      : decision === 'ESCALATE'
        ? 'Human support ticket created with context.'
        : 'Draft marked ' + transition.status.toLowerCase() + '; no side effects existed to roll back.',
  })
}

export const POST = withObservability(
  { name: 'ai-ops.decision' },
  withRateLimit({ limit: 30, windowSec: 60, name: 'ai-ops-decision', message: 'Too many AI ops requests. Please slow down.' }, handler),
)
