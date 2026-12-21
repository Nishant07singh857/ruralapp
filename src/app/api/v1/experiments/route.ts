// Experiment registry (admin only) — 180-day Partition D.
// Persistence uses the proposed Experiment model via any-cast until the
// integrator lands the schema (parts/D/schema-proposal.txt). If the
// model/table is absent the routes return 503 NOT_CONFIGURED — they
// never fabricate a registry in memory.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import {
  assertExperimentAllowed,
  BlockedExperimentError,
  validateDefinition,
  type ExperimentDefinition,
} from '@/lib/experiments'
import { requireAdminMfa } from '@/lib/mfa-totp'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const dbx = db as any

const variantSchema = z.object({
  key: z.string().trim().min(1).max(64),
  weight: z.number().positive().max(1000),
})
const createSchema = z.object({
  key: z.string().trim().min(3).max(64),
  surface: z.string().trim().min(3).max(128),
  hypothesis: z.string().trim().max(2000).optional(),
  status: z.enum(['DRAFT', 'RUNNING', 'PAUSED', 'ENDED']).default('DRAFT'),
  rolloutPercent: z.number().min(0).max(100).default(0),
  variants: z.array(variantSchema).min(1).max(10),
  tags: z.array(z.string().trim().max(64)).max(20).default([]),
  controlVariant: z.string().trim().max(64).optional(),
})
const patchSchema = z.object({
  key: z.string().trim().min(3).max(64),
  status: z.enum(['DRAFT', 'RUNNING', 'PAUSED', 'ENDED']).optional(),
  rolloutPercent: z.number().min(0).max(100).optional(),
  killed: z.boolean().optional(), // kill switch: instant control for everyone
})

function registryUnavailable() {
  return fail(
    {
      code: 'NOT_CONFIGURED',
      message: 'Experiment registry table not migrated yet (see parts/D/schema-proposal.txt)',
    },
    503,
  )
}

async function audit(actorId: string, actorRole: string, action: string, resourceId: string, metadata: unknown) {
  try {
    await db.auditLog.create({
      data: {
        actorId,
        actorRole,
        action,
        resourceType: 'Experiment',
        resourceId,
        metadata: JSON.stringify(metadata),
      },
    })
  } catch {
    /* audit is best-effort until chained writer lands; never block admin action on it */
  }
}

async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!dbx.experiment) return registryUnavailable()
  try {
    const items = await dbx.experiment.findMany({ orderBy: { createdAt: 'desc' }, take: 200 })
    return ok({ items, total: items.length })
  } catch {
    return registryUnavailable()
  }
}

async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfa = requireAdminMfa(session as any)
  if (!mfa.ok) return fail({ code: mfa.code, message: 'Admin MFA verification required' }, 403)
  const parsed = await parseBody(req, createSchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  const def: ExperimentDefinition = { ...body, killed: false }
  try {
    assertExperimentAllowed(def) // guardrail: safety/Rx/consent/auth/pricing surfaces blocked
  } catch (e) {
    if (e instanceof BlockedExperimentError) {
      return fail({ code: 'BLOCKED_SURFACE', message: e.message }, 422)
    }
    throw e
  }
  const invalid = validateDefinition(def)
  if (invalid) return fail({ code: 'INVALID_EXPERIMENT', message: invalid }, 422)
  if (!dbx.experiment) return registryUnavailable()
  try {
    const created = await dbx.experiment.create({
      data: {
        key: body.key,
        surface: body.surface,
        hypothesis: body.hypothesis ?? null,
        status: body.status,
        rolloutPercent: body.rolloutPercent,
        variants: JSON.stringify(body.variants),
        tags: JSON.stringify(body.tags),
        controlVariant: body.controlVariant ?? 'control',
        killed: false,
        createdById: session.userId,
      },
    })
    await audit(session.userId, session.role, 'EXPERIMENT_CREATED', body.key, {
      surface: body.surface,
      status: body.status,
      rolloutPercent: body.rolloutPercent,
    })
    return ok({ item: created }, 201)
  } catch {
    return registryUnavailable()
  }
}

async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfa = requireAdminMfa(session as any)
  if (!mfa.ok) return fail({ code: mfa.code, message: 'Admin MFA verification required' }, 403)
  const parsed = await parseBody(req, patchSchema)
  if (!parsed.ok) return parsed.response
  if (!dbx.experiment) return registryUnavailable()
  try {
    const existing = await dbx.experiment.findUnique({ where: { key: parsed.data.key } })
    if (!existing) return fail({ code: 'NOT_FOUND', message: 'Experiment not found' }, 404)
    // Re-check guardrail on every mutation (defence in depth).
    assertExperimentAllowed({
      key: existing.key,
      surface: existing.surface,
      tags: safeJsonArray(existing.tags),
    })
    const updated = await dbx.experiment.update({
      where: { key: parsed.data.key },
      data: {
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.rolloutPercent !== undefined
          ? { rolloutPercent: parsed.data.rolloutPercent }
          : {}),
        ...(parsed.data.killed !== undefined ? { killed: parsed.data.killed } : {}),
      },
    })
    await audit(session.userId, session.role, 'EXPERIMENT_UPDATED', parsed.data.key, parsed.data)
    return ok({ item: updated })
  } catch (e) {
    if (e instanceof BlockedExperimentError) {
      return fail({ code: 'BLOCKED_SURFACE', message: e.message }, 422)
    }
    return registryUnavailable()
  }
}

function safeJsonArray(v: unknown): string[] {
  try {
    const parsed = typeof v === 'string' ? JSON.parse(v) : v
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
