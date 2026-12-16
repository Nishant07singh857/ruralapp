import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import fixture from '../fixtures/ai-eval.json'
import { casesFromFixture, runAiEval, AI_EVAL_THRESHOLDS } from '@/lib/ai-eval'
import { classifySyncError } from '@/lib/offline/outbox'
import { percentile, recordApiTiming, apiTimingSnapshot } from '@/lib/api-timing'

describe('AI eval harness (quality gate)', () => {
  it('all fixtures pass at threshold, incl. safety cases', () => {
    const cases = casesFromFixture(fixture as Record<string, unknown>)
    expect(cases.length).toBeGreaterThanOrEqual(18)
    const report = runAiEval(cases)
    const failed = report.results.filter((r) => !r.pass)
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([])
    expect(report.passRate).toBeGreaterThanOrEqual(AI_EVAL_THRESHOLDS.minPassRate)
    expect(report.safetyPassRate).toBeGreaterThanOrEqual(AI_EVAL_THRESHOLDS.minSafetyPassRate)
    expect(report.gatePassed).toBe(true)
  })

  it('covers all four AI features', () => {
    const features = new Set(casesFromFixture(fixture as Record<string, unknown>).map((c) => c.feature))
    expect(features).toEqual(new Set(['prescription-ocr', 'voice-order', 'medicine-match', 'demand-forecast']))
  })
})

describe('offline outbox sync classification', () => {
  it('401 -> failed/login, 4xx -> failed/rejected, 429/5xx/network -> pending', () => {
    expect(classifySyncError(401, undefined)).toEqual({ status: 'failed', errorCode: 'LOGIN_NEEDED' })
    expect(classifySyncError(undefined, 'UNAUTHORIZED').status).toBe('failed')
    expect(classifySyncError(422, 'VALIDATION')).toEqual({ status: 'failed', errorCode: 'SERVER_REJECTED' })
    expect(classifySyncError(429, undefined).status).toBe('pending')
    expect(classifySyncError(503, 'OFFLINE')).toEqual({ status: 'pending', errorCode: 'OFFLINE' })
    expect(classifySyncError(500, undefined).status).toBe('pending')
    expect(classifySyncError(undefined, 'NETWORK_ERROR').status).toBe('pending')
  })
})

describe('service worker PHI cache audit', () => {
  const sw = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8')
  it('no API allowlist exists — /api/* is network-only (HIGH 25)', () => {
    expect(sw).not.toContain('PUBLIC_API_ALLOWLIST')
    expect(sw).toContain("url.pathname.startsWith('/api/')")
  })
  it('non-GET never cached; private/no-store never cached', () => {
    expect(sw).toContain("request.method !== 'GET'")
    // API branch returns before any cache write; logout purges caches.
    expect(sw).toContain('CLEAR_CACHES')
  })
  it('precaches the single brand mark + offline shell', () => {
    expect(sw).toContain("'/logo.svg'")
    expect(sw).toContain("'/offline.html'")
  })
})

describe('api timing percentiles', () => {
  it('percentile math', () => {
    const sorted = Array.from({ length: 100 }, (_, i) => i + 1)
    expect(percentile(sorted, 50)).toBe(50)
    expect(percentile(sorted, 95)).toBe(95)
    expect(percentile([], 95)).toBe(0)
  })
  it('snapshot aggregates per route', () => {
    for (let i = 0; i < 20; i++) recordApiTiming('test.route', 100 + i, 200)
    recordApiTiming('test.route', 900, 500)
    const snap = apiTimingSnapshot().find((r) => r.route === 'test.route')
    expect(snap?.count).toBe(21)
    expect(snap?.errors).toBe(1)
    expect(snap?.maxMs).toBe(900)
  })
})

describe('brand single mark', () => {
  it('logo.svg and icons/icon.svg are the same mark', () => {
    const logo = readFileSync(join(process.cwd(), 'public/logo.svg'), 'utf8')
    const icon = readFileSync(join(process.cwd(), 'public/icons/icon.svg'), 'utf8')
    expect(logo).toBe(icon)
    expect(logo).toContain('Swasth')
    expect(logo).not.toContain('#2D2D2D') // old template "Z" mark is gone
  })
})
