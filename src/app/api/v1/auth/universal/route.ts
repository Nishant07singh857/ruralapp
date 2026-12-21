import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, unauthorized, requireSession } from '@/lib/api'
import { evaluateFamilyProfileAccess, googleConfig, loadIdentity, readLastRole } from '@/lib/universal-login'
import { resolveLanding, roleHome } from '@/lib/role-home'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET /api/v1/auth/universal — everything the shell needs for universal
// login in one call: every held role + landing, family profiles under this
// login (with consent state), ABHA link state (masked), and which
// secondary-login options are actually configured (env-gated, honest).
// PIN / fingerprint-face unlock removed 2026-12-21 (owner order) — no
// unlock options are advertised here any more.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const identity = await loadIdentity(db, session.userId)
  if (!identity) return unauthorized()

  const lastRole = await readLastRole(db, session.userId).catch(() => null)
  const landing = resolveLanding({
    roles: identity.roles,
    activeRole: session.role,
    lastRole,
    primaryRole: identity.user.role,
  })

  let familyProfiles: unknown[] = []
  let abha: { linked: boolean; masked: string | null; verificationStatus: string | null } = {
    linked: false, masked: null, verificationStatus: null,
  }
  if (identity.patientId) {
    const [members, consents, patient] = await Promise.all([
      db.familyMember.findMany({ where: { patientId: identity.patientId }, orderBy: { name: 'asc' } }),
      db.consent.findMany({ where: { patientId: identity.patientId } }),
      (db as any).patient.findUnique({
        where: { id: identity.patientId },
        select: { abhaNumberLast4: true, abhaAddress: true, abhaVerificationStatus: true },
      }).catch(() => null),
    ])
    familyProfiles = members.map((m: any) => {
      const access = evaluateFamilyProfileAccess({ member: m, ownPatientId: identity.patientId, consents })
      return {
        id: m.id,
        name: m.name,
        relationship: m.relationship,
        active: session.familyMemberId === m.id || (!session.familyMemberId && m.relationship === 'Self'),
        consentGranted: access.ok,
        consentRequired: !access.ok && access.code === 'FAMILY_CONSENT_REQUIRED',
      }
    })
    if (patient) {
      abha = {
        linked: Boolean(patient.abhaNumberLast4 || patient.abhaAddress),
        masked: patient.abhaNumberLast4 ? `XXXX-XXXX-XXXX-${patient.abhaNumberLast4}` : null,
        verificationStatus: patient.abhaVerificationStatus ?? null,
      }
    }
  }

  return ok({
    userId: session.userId,
    mustChangePassword: Boolean((identity.user as any).mustChangePassword),
    name: identity.user.name,
    preferredLanguage: identity.user.preferredLanguage,
    activeRole: landing.role,
    roles: identity.roles.map((r) => ({ role: r, path: roleHome(r).path, view: roleHome(r).view })),
    landing: { role: landing.role, path: landing.path, view: landing.view },
    familyProfiles,
    activeFamilyMemberId: session.familyMemberId ?? null,
    abha,
    googleAvailable: Boolean(googleConfig()),
    assisted: session.assistedBy ? { assistedBy: session.assistedBy, scope: session.scope ?? [] } : null,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
