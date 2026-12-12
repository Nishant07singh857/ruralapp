// POST /api/v1/auth/mfa/verify — confirm enrollment OR step-up verify.
// Body: { code } (6-digit TOTP) or { recoveryCode }.
//  * Pending enrollment + valid TOTP => enabled=true, recovery codes
//    returned ONCE (only hashes stored).
//  * Enabled + valid TOTP/recovery => { verified: true, mfaAt }.
//    NOTE: this does not by itself upgrade the JWT — the integrator
//    stamps `mfaAt` into a re-issued session token (see parts/D/notes.md);
//    requireAdminMfa() reads that claim. Returning mfaAt without the
//    integrator wiring must not be treated as proof by clients.
// Replay protection: a TOTP counter <= lastUsedCounter is rejected.
// Rate-limited; wrong codes fail closed with a generic error.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, forbidden, requireRole } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import {
  consumeRecoveryCode,
  decryptSecret,
  generateRecoveryCodes,
  parseMfaKey,
  verifyTotp,
} from '@/lib/mfa-totp'

export const runtime = 'nodejs'
const dbx = db as any

const bodySchema = z.object({
  code: z.string().trim().max(16).optional(),
  recoveryCode: z.string().trim().max(32).optional(),
})

async function handler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return forbidden('Admin access required')
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  if (!dbx.userMfa) return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)

  let row: any
  try {
    row = await dbx.userMfa.findUnique({ where: { userId: session.userId } })
  } catch {
    return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)
  }
  if (!row) return fail({ code: 'NOT_ENROLLED', message: 'MFA enrollment not started' }, 404)

  const invalid = () => fail({ code: 'INVALID_CODE', message: 'Invalid verification code' }, 401)

  // Recovery-code path (enabled records only).
  if (parsed.data.recoveryCode) {
    if (!row.enabled) return invalid()
    const remaining = consumeRecoveryCode(safeArray(row.recoveryCodeHashes), parsed.data.recoveryCode)
    if (!remaining) return invalid()
    await dbx.userMfa.update({
      where: { userId: session.userId },
      data: { recoveryCodeHashes: JSON.stringify(remaining), verifiedAt: new Date() },
    })
    await audit(session, 'MFA_RECOVERY_CODE_USED')
    return ok({ verified: true, mfaAt: Math.floor(Date.now() / 1000), recoveryCodesRemaining: remaining.length })
  }

  if (!parsed.data.code) return invalid()
  let secret: Buffer
  try {
    secret = decryptSecret(row.secretEncrypted, parseMfaKey(process.env.MFA_ENCRYPTION_KEY))
  } catch {
    return fail({ code: 'MFA_NOT_CONFIGURED', message: 'MFA secret cannot be decrypted; contact operator' }, 503)
  }
  const counter = verifyTotp(secret, parsed.data.code)
  if (counter === null) return invalid()
  if (row.lastUsedCounter !== null && row.lastUsedCounter !== undefined && counter <= row.lastUsedCounter) {
    return invalid() // replay of an already-used code
  }

  if (!row.enabled) {
    const { codes, hashes } = generateRecoveryCodes(10)
    await dbx.userMfa.update({
      where: { userId: session.userId },
      data: {
        enabled: true,
        recoveryCodeHashes: JSON.stringify(hashes),
        lastUsedCounter: counter,
        verifiedAt: new Date(),
      },
    })
    await audit(session, 'MFA_ENROLLED')
    return ok({
      verified: true,
      enrolled: true,
      mfaAt: Math.floor(Date.now() / 1000),
      recoveryCodes: codes, // shown once — store offline
    })
  }

  await dbx.userMfa.update({
    where: { userId: session.userId },
    data: { lastUsedCounter: counter, verifiedAt: new Date() },
  })
  await audit(session, 'MFA_VERIFIED')
  return ok({ verified: true, mfaAt: Math.floor(Date.now() / 1000) })
}

async function audit(session: { userId: string; role: string }, action: string) {
  try {
    await db.auditLog.create({
      data: { actorId: session.userId, actorRole: session.role, action, resourceType: 'UserMfa', resourceId: session.userId },
    })
  } catch { /* best-effort */ }
}

function safeArray(v: unknown): string[] {
  try {
    const p = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(p) ? p.map(String) : []
  } catch {
    return []
  }
}

export const POST = withRateLimit({ failClosed: true, limit: 10, windowSec: 300, name: 'mfa-verify' }, handler)
