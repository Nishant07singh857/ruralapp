// GET /api/v1/auth/mfa — own MFA status (admin roles). Never returns
// the secret or recovery hashes. 180-day Partition D.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { adminMfaRequired } from '@/lib/mfa-totp'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const dbx = db as any

async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!dbx.userMfa) {
    return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)
  }
  try {
    const row = await dbx.userMfa.findUnique({ where: { userId: session.userId } })
    return ok({
      enrolled: Boolean(row?.enabled),
      pendingEnrollment: Boolean(row && !row.enabled),
      required: adminMfaRequired(),
      recoveryCodesRemaining: row ? safeArray(row.recoveryCodeHashes).length : 0,
      verifiedAt: row?.verifiedAt ?? null,
    })
  } catch {
    return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)
  }
}

function safeArray(v: unknown): string[] {
  try {
    const p = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(p) ? p.map(String) : []
  } catch {
    return []
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
