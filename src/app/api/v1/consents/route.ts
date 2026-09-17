import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireSession, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

const GRANTEE_TYPES = ['DOCTOR', 'FAMILY_MEMBER', 'PHARMACY', 'LAB']
const SCOPES = ['HEALTH_RECORDS', 'PRESCRIPTIONS', 'LAB_REPORTS', 'ALL']

// GET /api/v1/consents — patient's consents (active + revoked + expired)
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const consents = await db.consent.findMany({
    where: { patientId: session.patientId },
    orderBy: { grantedAt: 'desc' },
  })

  // Resolve grantee names manually (no relation on Consent for granteeId)
  const doctorIds = Array.from(new Set(consents.filter((c) => c.granteeType === 'DOCTOR').map((c) => c.granteeId)))
  const fmIds = Array.from(new Set(consents.filter((c) => c.granteeType === 'FAMILY_MEMBER').map((c) => c.granteeId)))
  const pharmacyIds = Array.from(new Set(consents.filter((c) => c.granteeType === 'PHARMACY').map((c) => c.granteeId)))
  const labIds = Array.from(new Set(consents.filter((c) => c.granteeType === 'LAB').map((c) => c.granteeId)))

  const [doctors, familyMembers, pharmacies, labs] = await Promise.all([
    doctorIds.length
      ? db.doctor.findMany({ where: { id: { in: doctorIds } }, include: { user: { select: { name: true } } } })
      : Promise.resolve([] as { id: string; user: { name: string | null } | null }[]),
    fmIds.length
      ? db.familyMember.findMany({ where: { id: { in: fmIds } } })
      : Promise.resolve([] as { id: string; name: string }[]),
    pharmacyIds.length
      ? db.pharmacy.findMany({ where: { id: { in: pharmacyIds } }, select: { id: true, name: true } })
      : Promise.resolve([] as { id: string; name: string }[]),
    labIds.length
      ? db.lab.findMany({ where: { id: { in: labIds } }, select: { id: true, name: true } })
      : Promise.resolve([] as { id: string; name: string }[]),
  ])

  const doctorMap = new Map(doctors.map((d) => [d.id, d.user?.name || 'Doctor']))
  const fmMap = new Map(familyMembers.map((m) => [m.id, m.name]))
  const phMap = new Map(pharmacies.map((p) => [p.id, p.name]))
  const labMap = new Map(labs.map((l) => [l.id, l.name]))

  const items = consents.map((c) => {
    let granteeName = 'Unknown'
    if (c.granteeType === 'DOCTOR') granteeName = doctorMap.get(c.granteeId) || 'Unknown doctor'
    else if (c.granteeType === 'FAMILY_MEMBER') granteeName = fmMap.get(c.granteeId) || 'Unknown family member'
    else if (c.granteeType === 'PHARMACY') granteeName = phMap.get(c.granteeId) || 'Unknown pharmacy'
    else if (c.granteeType === 'LAB') granteeName = labMap.get(c.granteeId) || 'Unknown lab'

    // Compute current status (ACTIVE/REVOKED/EXPIRED) — DB still holds the historical value, but we check expiry
    let liveStatus = c.status
    if (c.status === 'ACTIVE' && c.expiresAt && new Date(c.expiresAt) < new Date()) {
      liveStatus = 'EXPIRED'
    }
    return { ...c, granteeName, liveStatus }
  })

  return ok({ items, total: items.length })
}

// POST /api/v1/consents — grant consent
// Body: { granteeType, granteeId, scope, expiresAt? }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const body = await req.json().catch(() => ({} as any))
  const { granteeType, granteeId, scope, expiresAt } = body || {}
  if (!GRANTEE_TYPES.includes(granteeType)) return badRequest('Invalid granteeType')
  if (!granteeId || typeof granteeId !== 'string') return badRequest('granteeId required')
  if (!SCOPES.includes(scope)) return badRequest('Invalid scope')

  // Validate grantee exists
  if (granteeType === 'DOCTOR') {
    const d = await db.doctor.findUnique({ where: { id: granteeId }, select: { id: true, verificationStatus: true } })
    if (!d) return badRequest('Doctor not found')
    if (d.verificationStatus !== 'APPROVED') return badRequest('Doctor is not verified')
  } else if (granteeType === 'FAMILY_MEMBER') {
    const fm = await db.familyMember.findUnique({ where: { id: granteeId }, select: { id: true, patientId: true } })
    if (!fm) return badRequest('Family member not found')
    if (fm.patientId !== session.patientId) return badRequest('Family member does not belong to you')
  } else if (granteeType === 'PHARMACY') {
    const p = await db.pharmacy.findUnique({ where: { id: granteeId }, select: { id: true, verificationStatus: true } })
    if (!p) return badRequest('Pharmacy not found')
    if (p.verificationStatus !== 'APPROVED') return badRequest('Pharmacy is not verified')
  } else if (granteeType === 'LAB') {
    const l = await db.lab.findUnique({ where: { id: granteeId }, select: { id: true, verificationStatus: true } })
    if (!l) return badRequest('Lab not found')
    if (l.verificationStatus !== 'APPROVED') return badRequest('Lab is not verified')
  }

  // Parse expiry (optional). Default to 1 year from today.
  let exp: Date | null = null
  if (expiresAt) {
    const parsed = new Date(expiresAt)
    if (Number.isNaN(parsed.getTime())) return badRequest('Invalid expiresAt')
    if (parsed.getTime() < Date.now()) return badRequest('expiresAt must be in the future')
    exp = parsed
  } else {
    exp = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
  }

  // Revoke existing active consents for the same grantee (only one active per grantee per patient)
  await db.consent.updateMany({
    where: { patientId: session.patientId, granteeId, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })

  const consent = await db.consent.create({
    data: {
      patientId: session.patientId,
      granteeId,
      granteeType,
      scope,
      grantedAt: new Date(),
      expiresAt: exp,
      status: 'ACTIVE',
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'CONSENT_GRANTED',
      resourceType: 'Consent',
      resourceId: consent.id,
      metadata: JSON.stringify({ granteeType, granteeId, scope, expiresAt: exp?.toISOString() || null }),
    },
  })

  return ok({ consent })
}
