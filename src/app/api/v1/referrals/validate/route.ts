import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  code: shortTextSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/referrals/validate — validate a referral code (no side effects)
// Body: { code } → returns { valid: boolean, referrerName?: string }
// Public-ish: doesn't require auth (anyone can check if a code is valid before
// submitting). The actual application of the code (referrals/route.ts POST)
// does require auth.
async function handler(req: NextRequest) {
  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const code = (body.code || '').toString().trim().toUpperCase()
  if (!code) return badRequest('Referral code is required')

  const referral = await db.referral.findFirst({ where: { code, referredUserId: null } })
  if (!referral) {
    return ok({ valid: false, message: 'Referral code not found' })
  }

  // Don't reveal full name — first name only, for privacy
  const referrer = await db.user.findUnique({
    where: { id: referral.referrerId },
    select: { name: true },
  })

  return ok({
    valid: true,
    referrerName: referrer?.name ? firstNameOnly(referrer.name) : null,
    message: 'Valid referral code',
  })
}

function firstNameOnly(name: string): string {
  // Take the first token; capitalize the first letter; mask the rest
  const first = name.split(/\s+/)[0] || name
  if (!first) return 'Someone'
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export const POST = withApiErrorEnvelope(withRateLimit({ limit: 10, windowSec: 60, name: 'referrals-validate' }, withObservability({ name: 'referrals.validate' }, handler)))
