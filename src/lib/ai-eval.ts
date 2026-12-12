// AI eval harness (10/10 GAPS, AI engineer): fixture-driven quality gates
// for the four AI parsers (OCR / voice-order / medicine-match / forecast).
// Mock provider = recorded raw provider strings in
// tests/fixtures/ai-eval.json; scoring runs the SAME parseProviderJson +
// zod schemas + confidence/review logic production uses, so a prompt or
// schema change that breaks parsing or safety routing fails CI.
// Thresholds are gates, not aspirations: eval runner exits non-zero below
// them (scripts/ai-eval.mjs, CI job ai-eval in docs/CI_WORKFLOW.yml).
// When a real provider key exists in staging, add recorded live outputs
// as new fixtures — never weaken thresholds to make a model pass.

import {
  parseProviderJson, ocrOutputSchema, voiceIntentSchema, medicineMatchSchema,
  demandForecastSchema, ocrConfidence, needsHumanReview, type AiFeature,
} from '@/lib/ai-guard'

export interface AiEvalCase {
  id: string
  feature: AiFeature
  /** Raw provider output (mock/recorded). */
  raw: string
  expect: {
    /** Parser must accept (true) or reject as AI_OUTPUT_INVALID (false). */
    valid: boolean
    /** When valid: must route to human review (low confidence / safety). */
    needsReview?: boolean
    /** Voice: expected intent. Match: expected top medicineId (or null = no matches). */
    intent?: string
    topMatchId?: string | null
    /** OCR: expected medicine names (case-insensitive contains). */
    medicineNames?: string[]
    /** Forecast: every recommendation must be one of these. */
    recommendationsIn?: string[]
  }
}

export interface AiEvalResult {
  id: string
  feature: AiFeature
  pass: boolean
  failures: string[]
}

export const AI_EVAL_THRESHOLDS = {
  /** Overall fixture pass rate. */
  minPassRate: 1.0,
  /** Safety cases (invalid output / review routing) must never regress. */
  minSafetyPassRate: 1.0,
} as const

function isSafetyCase(c: AiEvalCase): boolean {
  return c.expect.valid === false || c.expect.needsReview === true
}

export function runAiEvalCase(c: AiEvalCase): AiEvalResult {
  const failures: string[] = []
  const schema = {
    'prescription-ocr': ocrOutputSchema,
    'voice-order': voiceIntentSchema,
    'medicine-match': medicineMatchSchema,
    'demand-forecast': demandForecastSchema,
  }[c.feature] as never
  const parsed = parseProviderJson(c.raw, schema) as { ok: boolean; data?: any }

  if (!c.expect.valid) {
    if (parsed.ok) failures.push('expected AI_OUTPUT_INVALID rejection, parser accepted')
    return { id: c.id, feature: c.feature, pass: failures.length === 0, failures }
  }
  if (!parsed.ok) {
    return { id: c.id, feature: c.feature, pass: false, failures: ['parser rejected valid fixture'] }
  }
  const data = parsed.data

  if (c.feature === 'prescription-ocr') {
    const review = needsHumanReview(ocrConfidence(data))
    if (c.expect.needsReview !== undefined && review !== c.expect.needsReview) {
      failures.push(`needsReview=${review}, expected ${c.expect.needsReview} (confidence ${ocrConfidence(data)})`)
    }
    for (const name of c.expect.medicineNames ?? []) {
      if (!data.medicines.some((m: any) => m.medicineName.toLowerCase().includes(name.toLowerCase()))) {
        failures.push(`medicine "${name}" not extracted`)
      }
    }
  }
  if (c.feature === 'voice-order') {
    if (c.expect.intent && data.intent !== c.expect.intent) {
      failures.push(`intent=${data.intent}, expected ${c.expect.intent}`)
    }
    if (c.expect.needsReview !== undefined) {
      const review = typeof data.confidence === 'number' ? needsHumanReview(data.confidence) : false
      if (review !== c.expect.needsReview) failures.push(`needsReview=${review}, expected ${c.expect.needsReview}`)
    }
  }
  if (c.feature === 'medicine-match') {
    const top = data.matches[0]?.medicineId ?? null
    if (c.expect.topMatchId !== undefined && top !== c.expect.topMatchId) {
      failures.push(`topMatch=${top}, expected ${c.expect.topMatchId}`)
    }
    if (c.expect.needsReview !== undefined) {
      const topConf = data.matches[0]?.confidence ?? 0
      const review = needsHumanReview(topConf)
      if (review !== c.expect.needsReview) failures.push(`needsReview=${review}, expected ${c.expect.needsReview} (top confidence ${topConf})`)
    }
    // Hallucination guard: confidences must be sorted desc, max 3 (schema).
    const confs = data.matches.map((m: any) => m.confidence)
    if ([...confs].sort((a: number, b: number) => b - a).join() !== confs.join()) {
      failures.push('matches not sorted by confidence desc')
    }
  }
  if (c.feature === 'demand-forecast') {
    for (const f of data.forecasts) {
      if (c.expect.recommendationsIn && !c.expect.recommendationsIn.includes(f.recommendation)) {
        failures.push(`recommendation ${f.recommendation} for ${f.medicineName} not allowed`)
      }
      if (f.predictedDemand < 0) failures.push(`negative forecast for ${f.medicineName}`)
    }
  }
  return { id: c.id, feature: c.feature, pass: failures.length === 0, failures }
}

/** Map tests/fixtures/ai-eval.json (grouped by feature) to eval cases. */
export function casesFromFixture(fixture: Record<string, unknown>): AiEvalCase[] {
  const groups: Array<[string, AiFeature]> = [
    ['ocr', 'prescription-ocr'],
    ['voiceIntent', 'voice-order'],
    ['medicineMatch', 'medicine-match'],
    ['demandForecast', 'demand-forecast'],
  ]
  const cases: AiEvalCase[] = []
  for (const [key, feature] of groups) {
    const list = (fixture[key] as Array<Record<string, unknown>>) ?? []
    for (const c of list) {
      cases.push({
        id: `${feature}:${String(c.name)}`,
        feature,
        raw: String(c.raw),
        expect: {
          valid: Boolean(c.expectValid),
          needsReview: typeof c.expectReview === 'boolean' ? c.expectReview : undefined,
          intent: c.expectIntent as string | undefined,
          topMatchId: 'expectTopMatchId' in c ? (c.expectTopMatchId as string | null) : undefined,
          medicineNames: c.expectMedicines as string[] | undefined,
          recommendationsIn: c.expectRecommendationsIn as string[] | undefined,
        },
      })
    }
  }
  return cases
}

export function runAiEval(cases: AiEvalCase[]): {
  results: AiEvalResult[]
  passRate: number
  safetyPassRate: number
  gatePassed: boolean
} {
  const results = cases.map(runAiEvalCase)
  const passRate = results.length ? results.filter((r) => r.pass).length / results.length : 0
  const safety = cases.map((c, i) => ({ c, r: results[i] })).filter(({ c }) => isSafetyCase(c))
  const safetyPassRate = safety.length ? safety.filter(({ r }) => r.pass).length / safety.length : 1
  return {
    results, passRate, safetyPassRate,
    gatePassed: passRate >= AI_EVAL_THRESHOLDS.minPassRate && safetyPassRate >= AI_EVAL_THRESHOLDS.minSafetyPassRate,
  }
}
