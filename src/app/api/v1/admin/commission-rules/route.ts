import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// Commission config API (audit D-21: rules were DB/env-only, no admin
// surface). This is the backend the admin UI (Batch A) drives; rates
// are basis points (100 bps = 1%). Scopes:
//   DEFAULT / CATEGORY / PHARMACY        pharmacy settlement
//   DOCTOR_DEFAULT / LAB_DEFAULT         partner-type defaults
//   DOCTOR / LAB                         per-partner override
// Writes are MFA-gated + audit-logged. Rules are never hard-deleted:
// PATCH active=false retires a rule so past settlements stay explainable.

const SCOPES = [
  'DEFAULT',
  'CATEGORY',
  'PHARMACY',
  'DOCTOR',
  'LAB',
  'DOCTOR_DEFAULT',
  'LAB_DEFAULT',
] as const

const getQuerySchema = z.object({
  scope: z.enum(SCOPES).optional(),
  active: z.enum(['true', 'false']).optional(),
})

const postBodySchema = z.object({
  scope: z.enum(SCOPES),
  pharmacyId: idSchema.nullable().optional(),
  doctorId: idSchema.nullable().optional(),
  labId: idSchema.nullable().optional(),
  category: z.string().trim().min(1).max(100).nullable().optional(),
  rateBps: z.number().int().min(0).max(10000),
  effectiveFrom: z.string().max(64).optional(),
  effectiveTo: z.string().max(64).nullable().optional(),
})

const patchBodySchema = z.object({
  id: idSchema,
  active: z.boolean().optional(),
  rateBps: z.number().int().min(0).max(10000).optional(),
  effectiveTo: z.string().max(64).nullable().optional(),
})

function serializeRule(r: any) {
  return {
    id: r.id,
    scope: r.scope,
    pharmacyId: r.pharmacyId ?? null,
    doctorId: r.doctorId ?? null,
    labId: r.labId ?? null,
    category: r.category ?? null,
    rateBps: r.rateBps,
    active: r.active,
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo ?? null,
    createdBy: r.createdBy ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

function validateScopeFields(data: z.infer<typeof postBodySchema>): string | null {
  const required: Record<string, string | null | undefined> = {
    PHARMACY: data.pharmacyId,
    DOCTOR: data.doctorId,
    LAB: data.labId,
    CATEGORY: data.category,
  }
  if (data.scope in required && !required[data.scope]) {
    return `scope ${data.scope} requires ${data.scope === 'CATEGORY' ? 'category' : `${data.scope.toLowerCase()}Id`}`
  }
  // A rule must not carry a partner id its scope does not use — that is
  // how a pharmacy override silently becomes a doctor override.
  const stray =
    (data.scope !== 'PHARMACY' && data.pharmacyId) ||
    (data.scope !== 'DOCTOR' && data.doctorId) ||
    (data.scope !== 'LAB' && data.labId) ||
    (data.scope !== 'CATEGORY' && data.category)
  if (stray) return 'partner/category fields must match the scope'
  return null
}

async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const where: any = {}
  if (parsed.data.scope) where.scope = parsed.data.scope
  if (parsed.data.active) where.active = parsed.data.active === 'true'
  const rules = await (db as any).commissionRule.findMany({
    where,
    orderBy: [{ scope: 'asc' }, { effectiveFrom: 'desc' }],
    take: 500,
  })
  return ok({ items: rules.map(serializeRule) })
}

async function POSTHandler(req: NextRequest) {
  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'changing commission rules')
  if (mfaGate) return mfaGate

  const scopeError = validateScopeFields(parsed.data)
  if (scopeError) return fail({ code: 'INVALID_COMMISSION_RULE', message: scopeError }, 400)

  const effectiveFrom = parsed.data.effectiveFrom ? new Date(parsed.data.effectiveFrom) : new Date()
  const effectiveTo = parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null
  if (Number.isNaN(effectiveFrom.getTime()) || (effectiveTo && Number.isNaN(effectiveTo.getTime()))) {
    return fail({ code: 'INVALID_COMMISSION_RULE', message: 'effectiveFrom/effectiveTo must be valid dates' }, 400)
  }
  if (effectiveTo && effectiveTo <= effectiveFrom) {
    return fail({ code: 'INVALID_COMMISSION_RULE', message: 'effectiveTo must be after effectiveFrom' }, 400)
  }

  // Referenced partner must exist (FK would 500; this is a clean 404).
  const prisma = db as any
  if (parsed.data.pharmacyId && !(await prisma.pharmacy.findUnique({ where: { id: parsed.data.pharmacyId }, select: { id: true } }))) {
    return fail({ code: 'PARTNER_NOT_FOUND', message: 'Pharmacy not found' }, 404)
  }
  if (parsed.data.doctorId && !(await prisma.doctor.findUnique({ where: { id: parsed.data.doctorId }, select: { id: true } }))) {
    return fail({ code: 'PARTNER_NOT_FOUND', message: 'Doctor not found' }, 404)
  }
  if (parsed.data.labId && !(await prisma.lab.findUnique({ where: { id: parsed.data.labId }, select: { id: true } }))) {
    return fail({ code: 'PARTNER_NOT_FOUND', message: 'Lab not found' }, 404)
  }

  const rule = await prisma.commissionRule.create({
    data: {
      scope: parsed.data.scope,
      pharmacyId: parsed.data.pharmacyId ?? null,
      doctorId: parsed.data.doctorId ?? null,
      labId: parsed.data.labId ?? null,
      category: parsed.data.category ?? null,
      rateBps: parsed.data.rateBps,
      active: true,
      effectiveFrom,
      effectiveTo,
      createdBy: session.userId,
    },
  })
  await db.auditLog
    .create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'COMMISSION_RULE_CREATED',
        resourceType: 'CommissionRule',
        resourceId: rule.id,
        metadata: JSON.stringify(serializeRule(rule)),
      },
    })
    .catch(() => undefined)
  return ok(serializeRule(rule), 201)
}

async function PATCHHandler(req: NextRequest) {
  const parsed = await parseBody(req, patchBodySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'changing commission rules')
  if (mfaGate) return mfaGate

  const prisma = db as any
  const existing = await prisma.commissionRule.findUnique({ where: { id: parsed.data.id } })
  if (!existing) return fail({ code: 'COMMISSION_RULE_NOT_FOUND', message: 'Commission rule not found' }, 404)

  const data: any = {}
  if (parsed.data.active !== undefined) data.active = parsed.data.active
  if (parsed.data.rateBps !== undefined) data.rateBps = parsed.data.rateBps
  if (parsed.data.effectiveTo !== undefined) {
    data.effectiveTo = parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null
    if (data.effectiveTo && Number.isNaN(data.effectiveTo.getTime())) {
      return fail({ code: 'INVALID_COMMISSION_RULE', message: 'effectiveTo must be a valid date' }, 400)
    }
  }
  if (Object.keys(data).length === 0) {
    return fail({ code: 'INVALID_COMMISSION_RULE', message: 'Nothing to update' }, 400)
  }
  const rule = await prisma.commissionRule.update({ where: { id: parsed.data.id }, data })
  await db.auditLog
    .create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'COMMISSION_RULE_UPDATED',
        resourceType: 'CommissionRule',
        resourceId: rule.id,
        metadata: JSON.stringify({ before: serializeRule(existing), after: serializeRule(rule) }),
      },
    })
    .catch(() => undefined)
  return ok(serializeRule(rule))
}

export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
