import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import {
  verifyCallbackFreshness, verifyCallbackSignature, signCallbackPayload,
  callbackNonceHash, canRequestAbdmConsent, ABDM_CALLBACK_MAX_SKEW_SEC,
} from '@/lib/abdm'

const read = (p: string) => readFileSync(p, 'utf8')
const now = new Date('2026-12-16T12:00:00Z')
const ts = String(Math.floor(now.getTime() / 1000))

describe('HIGH22 callback freshness / replay window', () => {
  it('accepts fresh timestamp + nonce (unix and ISO)', () => {
    expect(verifyCallbackFreshness({ timestamp: ts, nonce: 'nonce-12345678', now }).ok).toBe(true)
    expect(verifyCallbackFreshness({ timestamp: now.toISOString(), nonce: 'nonce-12345678', now }).ok).toBe(true)
  })
  it('rejects stale and far-future timestamps (replay)', () => {
    const stale = String(Math.floor(now.getTime() / 1000) - ABDM_CALLBACK_MAX_SKEW_SEC - 1)
    const future = String(Math.floor(now.getTime() / 1000) + ABDM_CALLBACK_MAX_SKEW_SEC + 1)
    for (const timestamp of [stale, future]) {
      const v = verifyCallbackFreshness({ timestamp, nonce: 'nonce-12345678', now })
      expect(v.ok).toBe(false)
      if (!v.ok) expect(v.code).toBe('CALLBACK_STALE')
    }
  })
  it('rejects missing/short nonce and missing/garbage timestamp', () => {
    expect(verifyCallbackFreshness({ timestamp: ts, nonce: '', now }).ok).toBe(false)
    expect(verifyCallbackFreshness({ timestamp: ts, nonce: 'short', now }).ok).toBe(false)
    expect(verifyCallbackFreshness({ nonce: 'nonce-12345678', now }).ok).toBe(false)
    expect(verifyCallbackFreshness({ timestamp: 'not-a-date', nonce: 'nonce-12345678', now }).ok).toBe(false)
  })
  it('nonce hash is stable and does not contain the nonce', () => {
    expect(callbackNonceHash('nonce-12345678')).toBe(callbackNonceHash('nonce-12345678'))
    expect(callbackNonceHash('nonce-12345678')).not.toContain('nonce')
  })
})

describe('HIGH22 callback HMAC signature (when signing secret configured)', () => {
  const secret = 'test-signing-secret'
  const rawBody = '{"status":"VERIFIED"}'
  it('accepts a correct signature, rejects tampered body/nonce/missing', () => {
    const signature = signCallbackPayload({ timestamp: ts, nonce: 'nonce-12345678', rawBody, secret })
    expect(verifyCallbackSignature({ timestamp: ts, nonce: 'nonce-12345678', rawBody, signature, secret }))
      .toMatchObject({ ok: true, signatureChecked: true })
    expect(verifyCallbackSignature({ timestamp: ts, nonce: 'nonce-12345678', rawBody: '{"status":"FAILED"}', signature, secret }).ok).toBe(false)
    expect(verifyCallbackSignature({ timestamp: ts, nonce: 'other-nonce-99', rawBody, signature, secret }).ok).toBe(false)
    expect(verifyCallbackSignature({ timestamp: ts, nonce: 'nonce-12345678', rawBody, signature: null, secret }).ok).toBe(false)
  })
  it('without a signing secret, signature is not claimed as checked', () => {
    expect(verifyCallbackSignature({ timestamp: ts, nonce: 'nonce-12345678', rawBody, signature: null, secret: null }))
      .toMatchObject({ ok: true, signatureChecked: false })
  })
})

describe('HIGH22 consent only on verified ABHA', () => {
  it('PENDING/FAILED/null cannot request consent; VERIFIED can', () => {
    for (const abhaVerificationStatus of ['PENDING', 'FAILED', null]) {
      const v = canRequestAbdmConsent({ abhaAddress: 'ramesh@abdm', abhaVerificationStatus })
      expect(v.ok).toBe(false)
      if (!v.ok) expect(v.code).toBe('ABHA_NOT_VERIFIED')
    }
    expect(canRequestAbdmConsent({ abhaAddress: 'ramesh@abdm', abhaVerificationStatus: 'VERIFIED' }).ok).toBe(true)
    expect(canRequestAbdmConsent({ abhaAddress: null, abhaVerificationStatus: 'VERIFIED' }).ok).toBe(false)
    expect(canRequestAbdmConsent(null).ok).toBe(false)
  })
})

describe('HIGH22 routes enforce (source contract)', () => {
  it('both callbacks authenticate via nonce-claim helper before applying', () => {
    for (const f of [
      'src/app/api/v1/abha/callback/route.ts',
      'src/app/api/v1/abha/consents/callback/route.ts',
    ]) {
      const s = read(f)
      expect(s, f).toContain('authenticateAbdmCallback')
      expect(s, f).not.toContain('verifyCallbackSecret(req')
    }
    const helper = read('src/lib/abdm-callback.ts')
    expect(helper).toContain('ABDM_CALLBACK_NONCE_CLAIMED')
    expect(helper).toContain('CALLBACK_REPLAY')
    expect(helper).toContain('verifyCallbackFreshness')
    expect(helper).toContain('verifyCallbackSignature')
    // Claim happens before the helper returns success to the route.
    expect(helper.indexOf('ABDM_CALLBACK_NONCE_CLAIMED')).toBeLessThan(helper.indexOf('return { ok: true'))
  })
  it('consent POST gates on verified ABHA; verify stays honest (no fake VERIFIED)', () => {
    expect(read('src/app/api/v1/abha/consents/route.ts')).toContain('canRequestAbdmConsent')
    const verify = read('src/app/api/v1/abha/verify/route.ts')
    expect(verify).not.toMatch(/abhaVerificationStatus:\s*'VERIFIED'/)
    expect(verify).toContain('initiateLinkVerification')
  })
  it('callback applies are conditional (no VERIFIED->FAILED flip, no consent race)', () => {
    expect(read('src/app/api/v1/abha/callback/route.ts')).toContain('updateMany')
    expect(read('src/app/api/v1/abha/consents/callback/route.ts')).toContain('status: artefact.status')
  })
})
