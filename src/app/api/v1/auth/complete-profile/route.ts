import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, getSession } from '@/lib/api'
import { toSafeUser } from '@/lib/safe-user'
import { z } from 'zod'
import { normalizePreferredLanguage } from '@/lib/i18n/registry'
import { parseBody, scalarSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  preferredLanguage: scalarSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/auth/complete-profile
// Body: { name, preferredLanguage? }
// Minimal profile completion right after phone-OTP onboarding: the OTP
// step issues the session first (name may still be 'Pending'), then the
// UI collects name + language here. Authenticated via session cookie.
// Also renames the patient's "Self" family member to match.

async function POSTHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Please log in first.' }, 401)

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const name = (body.name || '').toString().trim()
  if (name.length < 2 || name.length > 80) return badRequest('Please enter your full name.')
  const preferredLanguage = normalizePreferredLanguage(body.preferredLanguage)

  const user = await db.user.update({
    where: { id: session.userId },
    data: { name, ...(preferredLanguage ? { preferredLanguage } : {}) },
    include: { patient: { include: { familyMembers: true } } },
  })

  const self = user.patient?.familyMembers.find((m) => m.relationship === 'Self')
  if (self && self.name !== name) {
    await db.familyMember.update({ where: { id: self.id }, data: { name } }).catch(() => {})
  }

  return ok({ ok: true, user: toSafeUser(user as any), name, preferredLanguage: user.preferredLanguage })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
