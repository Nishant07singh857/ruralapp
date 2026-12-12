import { describe, it, expect, beforeEach } from 'vitest'
import {
  guardAiRequest, parseProviderJson, ocrOutputSchema, voiceIntentSchema,
  medicineMatchSchema, demandForecastSchema, ocrConfidence, needsHumanReview,
  quotaDecision, PROMPT_VERSIONS, AI_FEATURES, _resetDevAiCounters,
  type AiGuardConfig,
} from '@/lib/ai-guard'
import fixtures from '../fixtures/ai-eval.json'

const devCfg: AiGuardConfig = {
  dailyQuotaPerUser: 3, dailyCostCapPaisePerUser: 10000, lowConfidenceThreshold: 0.6,
  providerName: null, dpaConfirmed: false, isProd: false,
}

beforeEach(() => _resetDevAiCounters())

describe('guardAiRequest', () => {
  it('requires auth', async () => {
    const r = await guardAiRequest({ feature: 'voice-order', userId: null, phiConsent: 'staff-care', config: devCfg })
    expect(r).toMatchObject({ ok: false, code: 'AI_UNAUTHENTICATED', status: 401 })
  })
  it('patient PHI without patientId/consent is denied (consent gate)', async () => {
    const r = await guardAiRequest({ feature: 'prescription-ocr', userId: 'u1', patientId: null, phiConsent: 'patient', config: devCfg })
    expect(r).toMatchObject({ ok: false, code: 'AI_CONSENT_REQUIRED', status: 403 })
  })
  it('prod without DPA config fails closed', async () => {
    const r = await guardAiRequest({
      feature: 'demand-forecast', userId: 'u1', phiConsent: 'staff-care',
      config: { ...devCfg, isProd: true },
    })
    expect(r).toMatchObject({ ok: false, code: 'AI_PROVIDER_NOT_CONFIGURED', status: 503 })
  })
  it('enforces per-user daily quota (mocked counter, no provider call)', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await guardAiRequest({ feature: 'medicine-match', userId: 'u-quota', phiConsent: 'staff-care', config: devCfg })
      expect(r.ok).toBe(true)
      if (r.ok) expect(r.promptVersion).toBe(PROMPT_VERSIONS['medicine-match'])
    }
    const blocked = await guardAiRequest({ feature: 'medicine-match', userId: 'u-quota', phiConsent: 'staff-care', config: devCfg })
    expect(blocked).toMatchObject({ ok: false, code: 'AI_QUOTA_EXCEEDED', status: 429 })
    // A different user is unaffected.
    const other = await guardAiRequest({ feature: 'medicine-match', userId: 'u-other', phiConsent: 'staff-care', config: devCfg })
    expect(other.ok).toBe(true)
  })
  it('enforces daily cost cap', () => {
    expect(quotaDecision({ count: 0, costPaise: 9990 }, 80, devCfg))
      .toMatchObject({ allowed: false, code: 'AI_COST_CAP_EXCEEDED' })
    expect(quotaDecision({ count: 0, costPaise: 0 }, 80, devCfg).allowed).toBe(true)
  })
  it('every feature has a prompt version', () => {
    for (const f of AI_FEATURES) expect(PROMPT_VERSIONS[f]).toMatch(/-v\d+$/)
  })
})

describe('provider output schema validation (eval fixtures, mocked provider)', () => {
  for (const c of fixtures.ocr) {
    it(`ocr: ${c.name}`, () => {
      const r = parseProviderJson(c.raw, ocrOutputSchema)
      expect(r.ok).toBe(c.expectValid)
      if (r.ok) expect(needsHumanReview(ocrConfidence(r.data), devCfg)).toBe(c.expectReview)
    })
  }
  for (const c of fixtures.voiceIntent) {
    it(`voice: ${c.name}`, () => {
      expect(parseProviderJson(c.raw, voiceIntentSchema).ok).toBe(c.expectValid)
    })
  }
  for (const c of fixtures.medicineMatch) {
    it(`match: ${c.name}`, () => {
      const r = parseProviderJson(c.raw, medicineMatchSchema)
      expect(r.ok).toBe(c.expectValid)
      if (r.ok && r.data.matches.length) {
        expect(needsHumanReview(r.data.matches[0].confidence, devCfg)).toBe(c.expectReview)
      }
    })
  }
  for (const c of fixtures.demandForecast) {
    it(`forecast: ${c.name}`, () => {
      expect(parseProviderJson(c.raw, demandForecastSchema).ok).toBe(c.expectValid)
    })
  }
  it('confidence routing: empty OCR goes to human review', () => {
    const r = parseProviderJson('{"medicines":[]}', ocrOutputSchema)
    expect(r.ok).toBe(true)
    if (r.ok) expect(needsHumanReview(ocrConfidence(r.data), devCfg)).toBe(true)
  })
})
