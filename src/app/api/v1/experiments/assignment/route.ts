// Experiment assignment — 180-day Partition D.
// GET /api/v1/experiments/assignment?key=<experiment_key>[&anonId=<id>]
// Subject = logged-in userId if present, else caller-supplied anonId
// (stable client-generated id, e.g. localStorage UUID). Fail-safe:
// unknown/unmigrated/blocklisted/killed => control, enrolled=false,
// HTTP 200 — assignment must never break the calling surface.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, getSession } from '@/lib/api'
import { assignVariant, recordExposure, type ExperimentDefinition } from '@/lib/experiments'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const querySchema = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{2,63}$/),
  anonId: z.string().trim().transform((v) => v.slice(0, 128)).optional(),
})

export const runtime = 'nodejs'

const dbx = db as any

async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, querySchema)
  if (!parsedQuery.ok) {
    return fail({ code: 'INVALID_KEY', message: 'key query param must be a valid experiment key' }, 400)
  }
  const { key, anonId } = parsedQuery.data
  const session = await getSession(req)
  const subjectId = session?.userId ?? (anonId || null)

  let def: ExperimentDefinition | null = null
  if (dbx.experiment) {
    try {
      const row = await dbx.experiment.findUnique({ where: { key } })
      if (row) {
        def = {
          key: row.key,
          status: row.status,
          rolloutPercent: row.rolloutPercent,
          surface: row.surface,
          tags: safeJsonArray(row.tags),
          variants: parseVariants(row.variants),
          killed: Boolean(row.killed),
          controlVariant: row.controlVariant ?? 'control',
        }
      }
    } catch {
      def = null // registry unavailable -> fail safe to control below
    }
  }

  if (!def) {
    return ok({ experimentKey: key, variant: 'control', enrolled: false, reason: 'unknown_experiment' })
  }

  const assignment = assignVariant(def, subjectId)
  // Exposure logging for funnel analysis (analytics.ts privacy contract:
  // key + variant only, no PHI). Fire-and-forget, never blocks response.
  void recordExposure(assignment, session?.userId ?? null, async (event) => {
    await db.domainEvent.create({ data: event })
  })
  return ok(assignment)
}

function parseVariants(v: unknown): ExperimentDefinition['variants'] {
  try {
    const parsed = typeof v === 'string' ? JSON.parse(v) : v
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((x) => x && typeof x.key === 'string' && Number.isFinite(x.weight))
      .map((x) => ({ key: String(x.key), weight: Number(x.weight) }))
  } catch {
    return []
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
