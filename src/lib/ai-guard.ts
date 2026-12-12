// AI hardening guard (90-day partition D). Every AI route must pass through
// guardAiRequest() before any provider call:
//   1. Auth is required by the route (requireSession/requireRole) — the guard
//      re-checks a userId is present and fails closed without one.
//   2. Provider DPA: in production, AI_PROVIDER_DPA_CONFIRMED=true and
//      AI_PROVIDER_NAME must be set, else AI is disabled (fail-closed).
//      Sending PHI to a processor without a DPA is not a config default.
//   3. PHI consent: patient callers need an active AI_PROCESSING consent
//      (DPDP). Staff acting inside care delivery (routed prescription,
//      pharmacy inventory) pass phiConsent: 'staff-care' with a documented
//      legitimate-use basis; demand-forecast carries no patient PHI.
//   4. Quota + cost cap: per-user/day request quota and estimated-cost cap,
//      counted in AiUsage (schema pending — see D-dpdp-ai.md). Until that
//      model exists: production fails closed, dev uses a per-process counter
//      (real limit, not durable across restarts/instances — documented).
//
// Provider output is never trusted: routes parse it with the zod schemas
// below (repair = strip fences/extract JSON block, then strict parse;
// unparseable = typed AI_OUTPUT_INVALID, never silently coerced PHI).
// Low-confidence results are routed to the AiReviewItem human queue and
// flagged needsReview so the UI does not present them as settled fact.

import { z } from 'zod'
import { checkConsent } from '@/lib/consent'

export const AI_FEATURES = ['prescription-ocr', 'voice-order', 'medicine-match', 'demand-forecast'] as const
export type AiFeature = (typeof AI_FEATURES)[number]

/** Bump when a prompt changes; sent in audit metadata + response meta. */
export const PROMPT_VERSIONS: Record<AiFeature, string> = {
  'prescription-ocr': 'ocr-v2',
  'voice-order': 'voice-intent-v2',
  'medicine-match': 'med-match-v2',
  'demand-forecast': 'demand-forecast-v2',
}

/** Estimated provider cost per call, paise. Override per feature via env. */
const DEFAULT_COST_PAISE: Record<AiFeature, number> = {
  'prescription-ocr': 150, 'voice-order': 120, 'medicine-match': 80, 'demand-forecast': 200,
}

export interface AiGuardConfig {
  dailyQuotaPerUser: number
  dailyCostCapPaisePerUser: number
  lowConfidenceThreshold: number
  providerName: string | null
  dpaConfirmed: boolean
  isProd: boolean
}

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

export function aiGuardConfig(env: NodeJS.ProcessEnv = process.env): AiGuardConfig {
  const thr = Number(env.AI_LOW_CONFIDENCE_THRESHOLD)
  return {
    dailyQuotaPerUser: envInt('AI_DAILY_QUOTA_PER_USER', 50),
    dailyCostCapPaisePerUser: envInt('AI_DAILY_COST_CAP_PAISE_PER_USER', 5000),
    lowConfidenceThreshold: Number.isFinite(thr) && thr > 0 && thr < 1 ? thr : 0.6,
    providerName: env.AI_PROVIDER_NAME?.trim() || null,
    dpaConfirmed: env.AI_PROVIDER_DPA_CONFIRMED === 'true',
    isProd: env.NODE_ENV === 'production',
  }
}

export function estimatedCostPaise(feature: AiFeature): number {
  return envInt(`AI_COST_PAISE_${feature.replace(/-/g, '_').toUpperCase()}`, DEFAULT_COST_PAISE[feature])
}

export type AiErrorCode =
  | 'AI_UNAUTHENTICATED' | 'AI_CONSENT_REQUIRED' | 'AI_QUOTA_EXCEEDED'
  | 'AI_COST_CAP_EXCEEDED' | 'AI_PROVIDER_NOT_CONFIGURED' | 'AI_OUTPUT_INVALID'
  | 'AI_PROVIDER_ERROR' | 'AI_LOW_CONFIDENCE'

/** Typed, UI-showable error. `fallback` tells the UI the manual path. */
export interface AiGuardFailure {
  ok: false
  status: number
  code: AiErrorCode
  message: string
  fallback: string
}
export interface AiGuardSuccess {
  ok: true
  promptVersion: string
  estimatedCostPaise: number
  quotaRemaining: number | null
}
export type AiGuardResult = AiGuardFailure | AiGuardSuccess

const FALLBACKS: Record<AiFeature, string> = {
  'prescription-ocr': 'Enter the prescription medicines manually.',
  'voice-order': 'Type your request instead of speaking.',
  'medicine-match': 'Search medicines by name.',
  'demand-forecast': 'Use the rule-based stock list.',
}

function failure(feature: AiFeature, status: number, code: AiErrorCode, message: string): AiGuardFailure {
  return { ok: false, status, code, message, fallback: FALLBACKS[feature] }
}

// --- Quota counting -------------------------------------------------------
// AiUsage delegate is accessed dynamically: the model is in the schema-needs
// handoff (D-dpdp-ai.md), not yet in prisma/schema.prisma. When it lands and
// the client is regenerated this code uses it with no change.
interface AiUsageDelegate {
  findUnique(args: unknown): Promise<{ requestCount: number; estimatedCostPaise: number } | null>
  upsert(args: unknown): Promise<unknown>
}
async function aiUsageDelegate(): Promise<AiUsageDelegate | null> {
  try {
    const { db } = await import('@/lib/db')
    const d = (db as unknown as Record<string, unknown>).aiUsage as AiUsageDelegate | undefined
    return d && typeof d.upsert === 'function' ? d : null
  } catch { return null }
}

// Dev-only per-process counters (never used in production — see header).
const devCounters = new Map<string, { count: number; costPaise: number }>()
export function _resetDevAiCounters() { devCounters.clear() }

export function quotaDecision(
  used: { count: number; costPaise: number },
  costPaise: number,
  cfg: AiGuardConfig,
): { allowed: boolean; code?: AiErrorCode } {
  if (used.count >= cfg.dailyQuotaPerUser) return { allowed: false, code: 'AI_QUOTA_EXCEEDED' }
  if (used.costPaise + costPaise > cfg.dailyCostCapPaisePerUser) {
    return { allowed: false, code: 'AI_COST_CAP_EXCEEDED' }
  }
  return { allowed: true }
}

function dayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10) // UTC day; documented simplification
}

async function consumeQuota(
  userId: string, feature: AiFeature, costPaise: number, cfg: AiGuardConfig,
): Promise<{ allowed: boolean; code?: AiErrorCode; remaining: number | null }> {
  const day = dayKey()
  // Durable AiUsage counter is production-only (see header): dev/test use
  // the per-process counter below, so a generated Prisma client + dummy
  // DATABASE_URL can never turn unit tests into live DB calls.
  const delegate = cfg.isProd ? await aiUsageDelegate() : null
  if (delegate) {
    try {
      const where = { userId_day_feature: { userId, day, feature } }
      const existing = await delegate.findUnique({ where })
      const used = { count: existing?.requestCount ?? 0, costPaise: existing?.estimatedCostPaise ?? 0 }
      const decision = quotaDecision(used, costPaise, cfg)
      if (!decision.allowed) return { ...decision, remaining: Math.max(0, cfg.dailyQuotaPerUser - used.count) }
      await delegate.upsert({
        where,
        create: { userId, day, feature, requestCount: 1, estimatedCostPaise: costPaise },
        update: { requestCount: { increment: 1 }, estimatedCostPaise: { increment: costPaise } },
      })
      return { allowed: true, remaining: cfg.dailyQuotaPerUser - used.count - 1 }
    } catch {
      // Counter store unreachable in prod: fail closed, never uncapped
      // provider spend and never an uncaught throw to the route.
      return { allowed: false, code: 'AI_PROVIDER_NOT_CONFIGURED', remaining: null }
    }
  }
  if (cfg.isProd) {
    // No durable counter in prod = no uncapped provider spend. Fail closed.
    return { allowed: false, code: 'AI_PROVIDER_NOT_CONFIGURED', remaining: null }
  }
  const key = `${userId}:${day}:${feature}`
  const used = devCounters.get(key) ?? { count: 0, costPaise: 0 }
  const decision = quotaDecision(used, costPaise, cfg)
  if (!decision.allowed) return { ...decision, remaining: Math.max(0, cfg.dailyQuotaPerUser - used.count) }
  devCounters.set(key, { count: used.count + 1, costPaise: used.costPaise + costPaise })
  return { allowed: true, remaining: cfg.dailyQuotaPerUser - used.count - 1 }
}

// --- Main guard -----------------------------------------------------------
export interface GuardAiOptions {
  feature: AiFeature
  userId: string | null | undefined
  /** Patient whose PHI is processed; required when phiConsent='patient'. */
  patientId?: string | null
  /** 'patient' = DPDP AI_PROCESSING consent required. 'staff-care' = staff
   *  inside care delivery / no patient PHI (documented per route). */
  phiConsent: 'patient' | 'staff-care'
  config?: AiGuardConfig
}

export async function guardAiRequest(opts: GuardAiOptions): Promise<AiGuardResult> {
  const cfg = opts.config ?? aiGuardConfig()
  const { feature } = opts
  if (!opts.userId) return failure(feature, 401, 'AI_UNAUTHENTICATED', 'Authentication required')
  if (cfg.isProd && (!cfg.dpaConfirmed || !cfg.providerName)) {
    return failure(feature, 503, 'AI_PROVIDER_NOT_CONFIGURED',
      'AI provider is not configured with a confirmed data-processing agreement.')
  }
  if (opts.phiConsent === 'patient') {
    if (!opts.patientId) {
      return failure(feature, 403, 'AI_CONSENT_REQUIRED', 'Patient consent for AI processing is required.')
    }
    const consent = await checkConsent(opts.patientId, 'AI_PROCESSING')
    if (!consent.allowed) {
      return failure(feature, 403, 'AI_CONSENT_REQUIRED',
        'Please allow AI processing in Privacy & Consents before using this feature.')
    }
  }
  const cost = estimatedCostPaise(feature)
  const quota = await consumeQuota(opts.userId, feature, cost, cfg)
  if (!quota.allowed) {
    const code = quota.code ?? 'AI_QUOTA_EXCEEDED'
    return failure(feature, code === 'AI_PROVIDER_NOT_CONFIGURED' ? 503 : 429, code,
      code === 'AI_COST_CAP_EXCEEDED'
        ? 'Daily AI cost limit reached for your account.'
        : code === 'AI_PROVIDER_NOT_CONFIGURED'
          ? 'AI usage tracking is not configured yet.'
          : 'Daily AI request limit reached for your account.')
  }
  return { ok: true, promptVersion: PROMPT_VERSIONS[feature], estimatedCostPaise: cost, quotaRemaining: quota.remaining }
}

/** Response body for a guard failure (typed code the UI can branch on). */
export function aiFailureBody(f: AiGuardFailure) {
  return { success: false, error: { code: f.code, message: f.message, fallback: f.fallback } }
}

// --- Provider-output schemas (strict; repair only fences/prose wrapper) ---
const nullableStr = z.string().max(500).nullable().optional().transform((v) => v ?? null)

export const ocrOutputSchema = z.object({
  doctorName: nullableStr, doctorRegNumber: nullableStr, doctorQualifications: nullableStr,
  patientName: nullableStr, patientAge: nullableStr, patientWeight: nullableStr,
  issuedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v ?? null),
  diagnosis: nullableStr, notes: z.string().max(2000).nullable().optional().transform((v) => v ?? null),
  confidence: z.number().min(0).max(1).optional(),
  medicines: z.array(z.object({
    medicineName: z.string().trim().min(1).max(200),
    strength: nullableStr, dosage: nullableStr, frequency: nullableStr,
    duration: nullableStr,
    quantity: z.number().int().min(0).max(10000).nullable().optional().transform((v) => v ?? null),
    instructions: nullableStr,
  })).max(50).default([]),
})
export type OcrOutput = z.infer<typeof ocrOutputSchema>

export const voiceIntentSchema = z.object({
  intent: z.enum(['find_medicine', 'track_order', 'book_appointment', 'upload_prescription', 'other']),
  entities: z.object({
    medicineName: nullableStr, orderCode: nullableStr, doctorName: nullableStr,
    specialty: nullableStr, query: nullableStr,
  }).default({ medicineName: null, orderCode: null, doctorName: null, specialty: null, query: null }),
  suggestedView: z.enum(['find-medicine', 'orders', 'doctors', 'prescriptions', 'home']).nullable().optional(),
  suggestedParams: z.record(z.string(), z.string().max(200)).optional(),
  response: z.string().max(1000).default(''),
  confidence: z.number().min(0).max(1).optional(),
})
export type VoiceIntentOutput = z.infer<typeof voiceIntentSchema>

export const medicineMatchSchema = z.object({
  matches: z.array(z.object({
    medicineId: z.string().min(1).max(100),
    confidence: z.number().min(0).max(1),
    reason: z.string().max(500).default(''),
  })).max(3).default([]),
})
export type MedicineMatchOutput = z.infer<typeof medicineMatchSchema>

export const demandForecastSchema = z.object({
  narrative: z.string().max(2000).default(''),
  forecasts: z.array(z.object({
    medicineName: z.string().trim().min(1).max(200),
    predictedDemand: z.number().min(0).max(1000000),
    recommendation: z.enum(['RESTOCK_URGENT', 'RESTOCK_SOON', 'OK', 'OVERSTOCK']),
    reason: z.string().max(500).default(''),
    confidence: z.number().min(0).max(1).optional(),
  })).max(500).default([]),
})
export type DemandForecastOutput = z.infer<typeof demandForecastSchema>

/** Repair = strip code fences / prose wrapper, then JSON.parse + zod. No coercion of wrong types. */
export function parseProviderJson<T>(raw: string, schema: z.ZodType<T>): { ok: true; data: T } | { ok: false; code: 'AI_OUTPUT_INVALID' } {
  let cleaned = String(raw ?? '').trim()
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  }
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1)
  let parsed: unknown
  try { parsed = JSON.parse(cleaned) } catch { return { ok: false, code: 'AI_OUTPUT_INVALID' } }
  const result = schema.safeParse(parsed)
  if (!result.success) return { ok: false, code: 'AI_OUTPUT_INVALID' }
  return { ok: true, data: result.data }
}

/**
 * Confidence for OCR when the provider does not self-report: fraction of
 * key fields populated. A prescription with no medicines is low confidence
 * by definition — a human must look at it.
 */
export function ocrConfidence(o: OcrOutput): number {
  if (typeof o.confidence === 'number') return o.confidence
  if (o.medicines.length === 0) return 0.2
  const fields = [o.doctorName, o.patientName, o.issuedAt, o.diagnosis]
  const filled = fields.filter(Boolean).length
  const medQuality = o.medicines.filter((m) => m.strength || m.dosage || m.frequency).length / o.medicines.length
  return Math.round((0.4 + 0.3 * (filled / fields.length) + 0.3 * medQuality) * 100) / 100
}

export function needsHumanReview(confidence: number, cfg: AiGuardConfig = aiGuardConfig()): boolean {
  return confidence < cfg.lowConfidenceThreshold
}

/**
 * Enqueue a low-confidence result for human review. AiReviewItem is schema-
 * pending; until it exists this audit-logs and reports queued:false — the
 * caller must still flag needsReview to the UI (never silently trusted).
 * Payload must be minimised by the caller (no raw image/audio, no full PHI).
 */
export async function enqueueAiReview(item: {
  feature: AiFeature; userId: string; patientId?: string | null
  confidence: number; summary: string; payload: unknown
}): Promise<{ queued: boolean; reviewId: string | null }> {
  try {
    const { db } = await import('@/lib/db')
    const delegate = (db as unknown as Record<string, unknown>).aiReviewItem as
      { create(args: unknown): Promise<{ id: string }> } | undefined
    if (delegate && typeof delegate.create === 'function') {
      const row = await delegate.create({
        data: {
          feature: item.feature, userId: item.userId, patientId: item.patientId ?? null,
          confidence: item.confidence, summary: item.summary.slice(0, 500),
          payload: JSON.stringify(item.payload).slice(0, 8000),
          promptVersion: PROMPT_VERSIONS[item.feature], status: 'PENDING',
        },
      })
      return { queued: true, reviewId: row.id }
    }
    await db.auditLog.create({
      data: {
        actorId: item.userId, action: 'AI_LOW_CONFIDENCE_REVIEW_PENDING',
        resourceType: 'AiReviewItem',
        metadata: JSON.stringify({
          feature: item.feature, confidence: item.confidence,
          summary: item.summary.slice(0, 200), promptVersion: PROMPT_VERSIONS[item.feature],
          note: 'AiReviewItem model not yet in schema; see D-dpdp-ai.md',
        }),
      },
    })
    return { queued: false, reviewId: null }
  } catch {
    return { queued: false, reviewId: null }
  }
}
