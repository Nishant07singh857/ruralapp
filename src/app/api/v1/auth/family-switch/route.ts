import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { fail, unauthorized, requireSession } from '@/lib/api'
import { withAuthCookie } from '@/lib/auth-cookies'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { signSession } from '@/lib/auth'
import { audit, buildSessionClaims, evaluateFamilyProfileAccess, loadIdentity } from '@/lib/universal-login'
import { isAppRole } from '@/lib/role-home'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { requireFeature } from '@/lib/plans'

export const runtime = 'nodejs'

// POST /api/v1/auth/family-switch { familyMemberId }
// Family profiles under ONE login: switch the active profile without
// re-login. Self is always allowed; another member's profile needs an
// ACTIVE consent (ALL/HEALTH_RECORDS) recorded for that member via
// POST /consents — consent is re-read from the DB on every switch, so
// revoking it stops the next switch immediately.
const bodySchema = z.object({ familyMemberId: z.string().trim().min(1).max(64) })

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  if (session.assistedBy) return fail({ code: 'ASSISTED_SCOPE', message: 'Assisted sessions cannot switch family profiles.' }, 403)
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response

  const identity = await loadIdentity(db, session.userId)
  if (!identity?.patientId) return fail({ code: 'NO_PATIENT_PROFILE', message: 'Patient profile required.' }, 403)

  const member = await db.familyMember.findUnique({ where: { id: parsed.data.familyMemberId } })
  if (!member) return fail({ code: 'FAMILY_PROFILE_NOT_FOUND', message: 'Family profile not found.' }, 404)
  const consents = await db.consent.findMany({ where: { patientId: identity.patientId } })
  const access = evaluateFamilyProfileAccess({ member, ownPatientId: identity.patientId, consents })
  if (!access.ok) {
    await audit(db, session.userId, session.role, 'FAMILY_SWITCH_DENIED', member.id, { code: access.code })
    return fail(
      {
        code: access.code,
        message: access.code === 'FAMILY_CONSENT_REQUIRED'
          ? 'Consent is needed before opening this family profile. Please record consent first.'
          : 'This family profile does not belong to your account.',
      },
      403,
    )
  }

  // Patient Care gate (audit D-21): switching into ANOTHER family
  // member's profile is the paid caregiver feature; one's own profile
  // (via 'self') is always free. Consent above is still required —
  // payment never substitutes for consent.
  if (access.via !== 'self') {
    const feature = await requireFeature(session.userId, 'patient.family_caregiver', {
      role: session.role,
    })
    if (!feature.ok) return NextResponse.json(feature.body, { status: feature.status })
  }

  const activeRole = isAppRole(session.role) && identity.roles.includes(session.role) ? session.role : identity.roles[0]
  const claims = buildSessionClaims(identity, activeRole, { familyMemberId: member.id, mfaAt: session.mfaAt, sid: session.sid })
  const token = await signSession(claims)
  await audit(db, session.userId, session.role, 'FAMILY_SWITCHED', member.id, { via: access.via, relationship: member.relationship })
  const res = NextResponse.json({
    success: true,
    data: { session: claims, familyProfile: { id: member.id, name: member.name, relationship: member.relationship } },
  })
  withAuthCookie(res, token)
  return res
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 30, windowSec: 300, name: 'family-switch' }, handler))
