import { NextRequest } from 'next/server'
import { ok, roleGate } from '@/lib/api'
import { getDbSize } from '@/lib/db-size'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET /api/v1/admin/db-size — DB size vs configured limit (audit item 57).
// limitMb/usedPct are null ("unknown") until DB_SIZE_LIMIT_MB is set from
// the Neon/Render plan quota; size is measured, never estimated.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  return ok(await getDbSize())
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
