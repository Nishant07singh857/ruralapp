import { NextRequest } from 'next/server'
import { ok, unauthorized, requireSession } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { AI_OPS_KINDS, AI_OPS_ROLE_GATES, vendorGate } from '@/lib/ai-ops'

export const runtime = 'nodejs'

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const gate = vendorGate()
  return ok({
    engine: 'deterministic',
    vendorLlm: { enabled: gate.enabled, code: gate.code, message: gate.message, fallback: gate.fallback },
    humanInLoop: true,
    autoSend: false,
    autoExecute: false,
    kinds: AI_OPS_KINDS.map((kind) => ({ kind, allowedForYourRole: AI_OPS_ROLE_GATES[kind].includes(session.role) })),
  })
}

export const GET = withObservability({ name: 'ai-ops.status' }, handler)
