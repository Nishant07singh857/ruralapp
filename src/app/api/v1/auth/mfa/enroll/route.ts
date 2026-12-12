// POST /api/v1/auth/mfa/enroll — start TOTP enrollment (admin only).
// Creates a PENDING secret (enabled=false), encrypted at rest with
// MFA_ENCRYPTION_KEY (fail-closed if unset). The plaintext secret is
// returned exactly once, here, for authenticator setup; enrollment only
// activates after POST /auth/mfa/verify with a valid code. Re-enrolling
// while already enabled is refused (disable first, with a valid code).
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, forbidden, requireRole } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import {
  MfaConfigError,
  encryptSecret,
  generateTotpSecret,
  otpauthUrl,
  parseMfaKey,
} from '@/lib/mfa-totp'

export const runtime = 'nodejs'
const dbx = db as any

async function handler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return forbidden('Admin access required')
  if (!dbx.userMfa) return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)

  let key: Buffer
  try {
    key = parseMfaKey(process.env.MFA_ENCRYPTION_KEY)
  } catch (e) {
    return fail(
      { code: 'MFA_NOT_CONFIGURED', message: e instanceof MfaConfigError ? e.message : 'MFA not configured' },
      503,
    )
  }

  try {
    const existing = await dbx.userMfa.findUnique({ where: { userId: session.userId } })
    if (existing?.enabled) {
      return fail({ code: 'ALREADY_ENROLLED', message: 'MFA already enabled; disable it first' }, 409)
    }
    const { secretBytes, secretBase32 } = generateTotpSecret()
    const data = {
      secretEncrypted: encryptSecret(secretBytes, key),
      enabled: false,
      recoveryCodeHashes: JSON.stringify([]),
      lastUsedCounter: null,
      verifiedAt: null,
    }
    await dbx.userMfa.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId, ...data },
      update: data,
    })
    try {
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'MFA_ENROLL_STARTED',
          resourceType: 'UserMfa',
          resourceId: session.userId,
        },
      })
    } catch { /* best-effort audit */ }
    return ok({
      secretBase32, // shown once — never retrievable again
      otpauthUrl: otpauthUrl({ secretBase32, account: session.email }),
      nextStep: 'POST /api/v1/auth/mfa/verify with a 6-digit code to activate',
    })
  } catch {
    return fail({ code: 'NOT_CONFIGURED', message: 'UserMfa table not migrated yet' }, 503)
  }
}

export const POST = withRateLimit({ failClosed: true, limit: 5, windowSec: 300, name: 'mfa-enroll' }, handler)
