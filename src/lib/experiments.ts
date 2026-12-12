// Feature flags + A/B experiments (180-day Partition D).
//
// Assignment is deterministic consistent hashing: bucket =
// sha256("<experimentKey>:<subjectId>") mapped to 0..9999 basis points.
// Same subject + same key => same bucket forever (stable across deploys,
// no DB read needed for the math). Rollout/variant changes only move
// subjects whose bucket crosses a boundary; raising rolloutPercent never
// un-enrolls an already-enrolled subject (bucket < rollout is monotonic).
//
// SAFETY GUARDRAIL (non-negotiable, enforced in code + tests): surfaces
// that protect patients or money can NEVER be experimented on — Schedule
// H/H1/X gating, prescription/Rx verification, consent, auth/OTP, pricing
// of scheduled drugs, payment capture, licence verification. An experiment
// whose key/surface/tags touch the blocklist is rejected at creation AND
// assignment fails safe to control. Experiments are for copy, layout,
// ordering of non-clinical content, reminders wording, etc.
//
// FAIL-SAFE: any doubt (unknown experiment, killed, draft, blocklisted,
// bad definition) => control variant, enrolled=false. An experiment must
// never break or alter a clinical/payment flow by failing.
//
// Registry persistence: proposed `Experiment` model (see
// ~/workspace/ruralapp-180d-parts/D/schema-proposal.txt). Until the
// integrator lands it, API routes use an any-cast Prisma client and fail
// safe/closed as documented there. This lib is pure (no DB import) so it
// is unit-testable without a database.

import crypto from 'crypto'

export type ExperimentStatus = 'DRAFT' | 'RUNNING' | 'PAUSED' | 'ENDED'

export interface ExperimentVariant {
  key: string
  /** Relative weight; normalized across variants. Must be > 0. */
  weight: number
}

export interface ExperimentDefinition {
  key: string
  status: ExperimentStatus
  /** 0..100 — percent of subjects enrolled at all. */
  rolloutPercent: number
  variants: ExperimentVariant[]
  /** Surface the experiment touches, e.g. 'home_banner', 'search_sort'. */
  surface: string
  tags?: string[]
  /** Per-experiment kill switch: true => everyone gets control instantly. */
  killed?: boolean
  /** Variant returned when not enrolled / fail-safe. Default 'control'. */
  controlVariant?: string
}

export interface Assignment {
  experimentKey: string
  variant: string
  enrolled: boolean
  bucket: number // 0..9999 basis points
  reason:
    | 'assigned'
    | 'not_in_rollout'
    | 'not_running'
    | 'killed'
    | 'global_kill_switch'
    | 'blocklisted_surface'
    | 'invalid_definition'
    | 'missing_subject'
}

/**
 * Surfaces that can never be experimented on. Matching is normalized
 * (lowercase, non-alphanumerics stripped) substring match against the
 * experiment key, surface and every tag — deliberately over-broad:
 * a false positive costs a rename, a false negative could A/B test a
 * drug-safety gate.
 */
export const BLOCKED_SURFACE_TERMS = [
  'schedule', // Schedule H/H1/X gate (src/lib/schedule-gate.ts)
  'prescription',
  'rxverify',
  'rxgate',
  'consent',
  'auth',
  'otp',
  'login',
  'password',
  'mfa',
  'pricing', // any price experiment risks scheduled-drug pricing
  'price',
  'payment',
  'checkoutamount',
  'licence',
  'license',
  'pharmacistapproval',
  'safetygate',
  'dosage',
  'dose',
  'eligibility',
  'kyc',
] as const

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Returns the blocked term matched, or null if the surface is allowed. */
export function blockedTermFor(input: {
  key?: string
  surface?: string
  tags?: string[]
}): string | null {
  const haystacks = [input.key ?? '', input.surface ?? '', ...(input.tags ?? [])].map(normalize)
  for (const term of BLOCKED_SURFACE_TERMS) {
    if (haystacks.some((h) => h.includes(term))) return term
  }
  return null
}

export class BlockedExperimentError extends Error {
  constructor(public readonly term: string) {
    super(
      `Experiment touches blocklisted surface "${term}": safety gates, ` +
        'Schedule-drug pricing, Rx/consent/auth flows cannot be experimented on',
    )
    this.name = 'BlockedExperimentError'
  }
}

/** Throwing guard for registry create/update paths. */
export function assertExperimentAllowed(def: Pick<ExperimentDefinition, 'key' | 'surface' | 'tags'>): void {
  const term = blockedTermFor(def)
  if (term) throw new BlockedExperimentError(term)
}

const KEY_RE = /^[a-z][a-z0-9_]{2,63}$/

export function validateDefinition(def: ExperimentDefinition): string | null {
  if (!KEY_RE.test(def.key)) return 'key must be snake_case, 3-64 chars, starting with a letter'
  if (!def.surface || def.surface.trim().length < 3) return 'surface is required'
  if (!Number.isFinite(def.rolloutPercent) || def.rolloutPercent < 0 || def.rolloutPercent > 100)
    return 'rolloutPercent must be 0..100'
  if (!Array.isArray(def.variants) || def.variants.length < 1) return 'at least one variant required'
  const seen = new Set<string>()
  for (const v of def.variants) {
    if (!v.key || seen.has(v.key)) return 'variant keys must be non-empty and unique'
    if (!Number.isFinite(v.weight) || v.weight <= 0) return 'variant weights must be > 0'
    seen.add(v.key)
  }
  return null
}

/** Stable bucket 0..9999 for (experimentKey, subjectId). Pure. */
export function bucketFor(experimentKey: string, subjectId: string): number {
  const digest = crypto.createHash('sha256').update(`${experimentKey}:${subjectId}`).digest()
  // First 4 bytes as uint32 -> basis points. Uniform enough for rollout.
  return Math.floor((digest.readUInt32BE(0) / 0x100000000) * 10000)
}

/** Global kill switch: EXPERIMENTS_KILL_SWITCH=1|true stops ALL experiments. */
export function globalKillSwitchOn(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.EXPERIMENTS_KILL_SWITCH ?? '').trim().toLowerCase()
  return v === '1' || v === 'true' || v === 'yes'
}

export function assignVariant(
  def: ExperimentDefinition,
  subjectId: string | null | undefined,
  opts: { env?: Record<string, string | undefined> } = {},
): Assignment {
  const control = def.controlVariant ?? 'control'
  const base = { experimentKey: def.key, variant: control, enrolled: false }
  if (!subjectId || !String(subjectId).trim()) return { ...base, bucket: -1, reason: 'missing_subject' }
  const bucket = bucketFor(def.key, String(subjectId))
  if (validateDefinition(def)) return { ...base, bucket, reason: 'invalid_definition' }
  if (blockedTermFor(def)) return { ...base, bucket, reason: 'blocklisted_surface' }
  if (globalKillSwitchOn(opts.env)) return { ...base, bucket, reason: 'global_kill_switch' }
  if (def.killed) return { ...base, bucket, reason: 'killed' }
  if (def.status !== 'RUNNING') return { ...base, bucket, reason: 'not_running' }
  if (bucket >= Math.round(def.rolloutPercent * 100)) return { ...base, bucket, reason: 'not_in_rollout' }

  // Variant split inside the enrolled slice, proportional to weights.
  const totalWeight = def.variants.reduce((s, v) => s + v.weight, 0)
  const pos = bucket / Math.max(1, Math.round(def.rolloutPercent * 100)) // 0..1 within rollout
  let acc = 0
  for (const v of def.variants) {
    acc += v.weight / totalWeight
    if (pos < acc) return { experimentKey: def.key, variant: v.key, enrolled: true, bucket, reason: 'assigned' }
  }
  const last = def.variants[def.variants.length - 1]
  return { experimentKey: def.key, variant: last.key, enrolled: true, bucket, reason: 'assigned' }
}

/**
 * Feature-flag convenience: a flag is a 1-variant experiment
 * (variant 'on', control 'off').
 */
export function flagEnabled(
  def: Omit<ExperimentDefinition, 'variants' | 'controlVariant'>,
  subjectId: string | null | undefined,
  opts: { env?: Record<string, string | undefined> } = {},
): boolean {
  const a = assignVariant(
    { ...def, variants: [{ key: 'on', weight: 1 }], controlVariant: 'off' },
    subjectId,
    opts,
  )
  return a.enrolled && a.variant === 'on'
}

/**
 * Funnel/exposure hook. Mirrors the analytics.ts privacy contract:
 * only experiment key + variant + enrolled, never PHI/free text.
 * The emitter is injected (route wires it to DomainEvent via any-cast,
 * or to emitEvent once 'experiment_exposure' joins ANALYTICS_EVENTS —
 * integrator decision, analytics.ts is shared). Never throws.
 */
export type ExposureEmitter = (event: {
  eventType: 'experiment_exposure'
  aggregateType: 'experiment'
  aggregateId: string
  actorId: string | null
  payload: string
}) => Promise<unknown>

export async function recordExposure(
  assignment: Assignment,
  actorId: string | null,
  emit: ExposureEmitter,
): Promise<boolean> {
  try {
    await emit({
      eventType: 'experiment_exposure',
      aggregateType: 'experiment',
      aggregateId: assignment.experimentKey.slice(0, 128),
      actorId,
      payload: JSON.stringify({ variant: assignment.variant, enrolled: assignment.enrolled }),
    })
    return true
  } catch {
    return false
  }
}
