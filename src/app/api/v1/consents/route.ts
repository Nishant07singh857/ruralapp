import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import { recordConsentEvent, legalNoticeStamp, PLATFORM_GRANTEE_ID, AI_PROVIDER_GRANTEE_ID } from '@/lib/consent'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  granteeType: z.string().trim().max(100).nullable().optional(),
  granteeId: z.union([z.literal(''), idSchema]).nullable().optional(),
  scope: z.string().trim().max(100).nullable().optional(),
  expiresAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
})


export const runtime = 'nodejs'

const GRANTEE_TYPES = ['DOCTOR', 'FAMILY_MEMBER', 'PHARMACY', 'LAB', 'PLATFORM', 'AI_PROVIDER']
const SCOPES = ['HEALTH_RECORDS', 'PRESCRIPTIONS', 'LAB_REPORTS', 'ALL', 'AI_PROCESSING', 'MARKETING']

// GET /api/v1/consents — patient's consents (active + revoked + expired)
async function GETHandler(req: NextRequest) {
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
    else if (c.granteeType === 'AI_PROVIDER') granteeName = 'AI processing'
    else if (c.granteeType === 'PLATFORM') granteeName = 'Offers & marketing'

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
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { granteeType, granteeId, scope, expiresAt } = body || {}
  if (!GRANTEE_TYPES.includes(granteeType)) return badRequest('Invalid granteeType')
  if (!SCOPES.includes(scope)) return badRequest('Invalid scope')
  // DPDP platform purposes have fixed grantees; clients cannot invent ids.
  let effectiveGranteeId = granteeId
  if (granteeType === 'AI_PROVIDER') {
    if (scope !== 'AI_PROCESSING') return badRequest('AI_PROVIDER consent requires scope AI_PROCESSING')
    effectiveGranteeId = AI_PROVIDER_GRANTEE_ID
  } else if (granteeType === 'PLATFORM') {
    if (scope !== 'MARKETING') return badRequest('PLATFORM consent requires scope MARKETING')
    effectiveGranteeId = PLATFORM_GRANTEE_ID
  } else if (scope === 'AI_PROCESSING' || scope === 'MARKETING') {
    return badRequest('AI_PROCESSING/MARKETING scopes require AI_PROVIDER/PLATFORM grantee')
  }
  if (!effectiveGranteeId || typeof effectiveGranteeId !== 'string') return badRequest('granteeId required')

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
    where: { patientId: session.patientId, granteeId: effectiveGranteeId, granteeType, scope, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })

  const consent = await db.consent.create({
    data: {
      patientId: session.patientId,
      granteeId: effectiveGranteeId,
      granteeType,
      scope,
      grantedAt: new Date(),
      expiresAt: exp,
      status: 'ACTIVE',
    },
  })

  await recordConsentEvent(consent.id, 'GRANTED', session.userId,
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null)
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'CONSENT_GRANTED',
      resourceType: 'Consent',
      resourceId: consent.id,
      metadata: JSON.stringify({ granteeType, granteeId: effectiveGranteeId, scope, expiresAt: exp?.toISOString() || null, ...legalNoticeStamp() }),
    },
  })

  return ok({ consent })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
