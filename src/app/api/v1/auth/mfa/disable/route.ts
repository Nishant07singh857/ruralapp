// POST /api/v1/auth/mfa/disable — disable own MFA; requires a valid
// TOTP or recovery code (a hijacked session alone cannot strip MFA).
// Allowed even when ADMIN_MFA_REQUIRED is on (with valid code) to avoid
// permanent lockout; the event is audited loudly. Operators should
// alert on MFA_DISABLED audit rows (see docs/INCIDENT_RESPONSE.md).
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { consumeRecoveryCode, decryptSecret, parseMfaKey, verifyTotp } from '@/lib/mfa-totp'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const dbx = db as any

const bodySchema = z.object({
  code: z.string().trim().max(16).optional(),
  recoveryCode: z.string().trim().max(32).optional(),
})

async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  if (!dbx.userMfa) return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)

  let row: any
  try {
    row = await dbx.userMfa.findUnique({ where: { userId: session.userId } })
  } catch {
    return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)
  }
  if (!row?.enabled) return fail({ code: 'NOT_ENROLLED', message: 'MFA is not enabled' }, 404)

  let valid = false
  if (parsed.data.recoveryCode) {
    valid = consumeRecoveryCode(safeArray(row.recoveryCodeHashes), parsed.data.recoveryCode) !== null
  } else if (parsed.data.code) {
    try {
      const secret = decryptSecret(row.secretEncrypted, parseMfaKey(process.env.MFA_ENCRYPTION_KEY))
      valid = verifyTotp(secret, parsed.data.code) !== null
    } catch {
      return fail({ code: 'MFA_NOT_CONFIGURED', message: 'MFA secret cannot be decrypted; contact operator' }, 503)
    }
  }
  if (!valid) return fail({ code: 'INVALID_CODE', message: 'Valid MFA code required to disable MFA' }, 401)

  await dbx.userMfa.delete({ where: { userId: session.userId } })
  try {
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'MFA_DISABLED',
        resourceType: 'UserMfa',
        resourceId: session.userId,
      },
    })
  } catch { /* best-effort */ }
  return ok({ disabled: true })
}

function safeArray(v: unknown): string[] {
  try {
    const p = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(p) ? p.map(String) : []
  } catch {
    return []
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 5, windowSec: 300, name: 'mfa-disable' }, handler))
