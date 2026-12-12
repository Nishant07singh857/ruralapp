import { describe, expect, it } from 'vitest'
import crypto from 'crypto'
import {
  validateAbhaNumber, formatAbhaNumber, maskAbhaNumber, maskAbhaFromLast4,
  abhaLast4, validateAbhaAddress, normalizeAbhaAddress, verhoeffValid,
  canSetVerificationStatus, encryptSensitiveValue, decryptSensitiveValue,
  hashSensitiveValue, isEncryptionConfigured, EncryptionNotConfiguredError,
  verifyCallbackSecret, getAbdmConfig, createAbdmGateway,
  AbdmNotConfiguredError, AbdmNotImplementedError, buildConsentRequestPayload,
  canConsentTransition, assertConsentTransition, ConsentTransitionError,
  effectiveConsentStatus, isConsentUsable,
} from '@/lib/abdm'

const TEST_ENV = {
  PHI_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
}

describe('ABHA number format', () => {
  it('accepts 14 digits with separators and normalizes', () => {
    const v = validateAbhaNumber('12-3456-7890-1234')
    expect(v.valid).toBe(true)
    expect(v.normalized).toBe('12345678901234')
    expect(validateAbhaNumber('1234 5678 9012 34').valid).toBe(true)
  })

  it('rejects wrong length, letters, and repeated digits', () => {
    expect(validateAbhaNumber('1234567890123').valid).toBe(false) // 13
    expect(validateAbhaNumber('123456789012345').valid).toBe(false) // 15
    expect(validateAbhaNumber('1234567890123a').valid).toBe(false)
    expect(validateAbhaNumber('11111111111111').valid).toBe(false)
    expect(validateAbhaNumber('').valid).toBe(false)
  })

  it('checksum is advisory only — format-valid numbers pass regardless', () => {
    const v = validateAbhaNumber('12345678901234')
    expect(v.valid).toBe(true)
    expect(typeof v.checksumAdvisory).toBe('boolean')
    expect(validateAbhaNumber('123').checksumAdvisory).toBeNull()
  })

  it('verhoeff validates a known-good Aadhaar-style checksum', () => {
    // 2363 is the canonical Verhoeff example (236 + check digit 3).
    expect(verhoeffValid('2363')).toBe(true)
    expect(verhoeffValid('2364')).toBe(false)
    expect(verhoeffValid('12a3')).toBe(false)
  })

  it('formats and masks — only last 4 ever shown', () => {
    expect(formatAbhaNumber('12345678901234')).toBe('12-3456-7890-1234')
    expect(maskAbhaNumber('12345678901234')).toBe('XX-XXXX-XXXX-1234')
    expect(maskAbhaFromLast4('9876')).toBe('XX-XXXX-XXXX-9876')
    expect(maskAbhaFromLast4(null)).toBe('XX-XXXX-XXXX-XXXX')
    expect(abhaLast4('12-3456-7890-1234')).toBe('1234')
  })
})

describe('ABHA address', () => {
  it('normalizes bare handle and case', () => {
    expect(normalizeAbhaAddress('  Ramesh.Kumar ')).toBe('ramesh.kumar@abdm')
    expect(validateAbhaAddress('ramesh.kumar@abdm').valid).toBe(true)
    expect(validateAbhaAddress('ramesh@sbx').valid).toBe(true)
  })

  it('rejects bad handles and domains', () => {
    expect(validateAbhaAddress('ab@abdm').valid).toBe(false) // too short
    expect(validateAbhaAddress('ramesh@gmail.com').valid).toBe(false)
    expect(validateAbhaAddress('ramesh..kumar@abdm').valid).toBe(false)
    expect(validateAbhaAddress('ramesh.@abdm').valid).toBe(false)
    expect(validateAbhaAddress('-ramesh@abdm').valid).toBe(false)
    expect(validateAbhaAddress('').valid).toBe(false)
  })
})

describe('verification status honesty rule', () => {
  it('only the gateway callback can set VERIFIED or FAILED', () => {
    expect(canSetVerificationStatus('VERIFIED', 'GATEWAY_CALLBACK')).toBe(true)
    expect(canSetVerificationStatus('VERIFIED', 'PATIENT_LINK')).toBe(false)
    expect(canSetVerificationStatus('VERIFIED', 'ADMIN')).toBe(false)
    expect(canSetVerificationStatus('VERIFIED', 'SYSTEM')).toBe(false)
    expect(canSetVerificationStatus('FAILED', 'ADMIN')).toBe(false)
    expect(canSetVerificationStatus('PENDING', 'PATIENT_LINK')).toBe(true)
    expect(canSetVerificationStatus('PENDING', 'ADMIN')).toBe(false)
  })
})

describe('encryption at rest', () => {
  it('round-trips and never contains the plaintext', () => {
    const enc = encryptSensitiveValue('12345678901234', TEST_ENV)
    expect(enc.startsWith('v1.')).toBe(true)
    expect(enc).not.toContain('12345678901234')
    expect(decryptSensitiveValue(enc, TEST_ENV)).toBe('12345678901234')
    // Random IV: same plaintext encrypts differently each time.
    expect(encryptSensitiveValue('12345678901234', TEST_ENV)).not.toBe(enc)
  })

  it('fails closed without a valid 32-byte key', () => {
    expect(isEncryptionConfigured({})).toBe(false)
    expect(isEncryptionConfigured({ PHI_ENCRYPTION_KEY: 'short' })).toBe(false)
    expect(() => encryptSensitiveValue('x', {}))
      .toThrow(EncryptionNotConfiguredError)
    const hexEnv = { PHI_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex') }
    expect(isEncryptionConfigured(hexEnv)).toBe(true)
  })

  it('tampered ciphertext does not decrypt', () => {
    const enc = encryptSensitiveValue('12345678901234', TEST_ENV)
    const parts = enc.split('.')
    parts[3] = Buffer.from('tampered-value!!').toString('base64url')
    expect(() => decryptSensitiveValue(parts.join('.'), TEST_ENV)).toThrow()
  })

  it('hash is keyed, stable, and domain-separated', () => {
    const a = hashSensitiveValue('12345678901234', 'abha-number', TEST_ENV)
    expect(a).toBe(hashSensitiveValue('12345678901234', 'abha-number', TEST_ENV))
    expect(a).not.toBe(hashSensitiveValue('12345678901234', 'insurance-policy', TEST_ENV))
    expect(a).not.toContain('12345678901234')
  })
})

describe('callback secret', () => {
  it('fail closed on missing/mismatched secrets', () => {
    expect(verifyCallbackSecret('s3cret', 's3cret')).toBe(true)
    expect(verifyCallbackSecret('wrong', 's3cret')).toBe(false)
    expect(verifyCallbackSecret(null, 's3cret')).toBe(false)
    expect(verifyCallbackSecret('s3cret', null)).toBe(false)
    expect(verifyCallbackSecret('', '')).toBe(false)
    expect(verifyCallbackSecret('s3cret-longer', 's3cret')).toBe(false)
  })
})

describe('ABDM gateway fail-closed config', () => {
  it('reports missing vars by name, never values', () => {
    const config = getAbdmConfig({})
    expect(config.configured).toBe(false)
    expect(config.missing).toContain('ABDM_CLIENT_ID')
    expect(config.missing).toContain('ABDM_HIU_ID')
    expect(config.callbackConfigured).toBe(false)
  })

  it('every gateway operation throws 503 when unconfigured', async () => {
    const gateway = createAbdmGateway({ env: {} })
    await expect(gateway.getAccessToken()).rejects.toBeInstanceOf(AbdmNotConfiguredError)
    await expect(gateway.initiateLinkVerification('p1')).rejects.toMatchObject({ status: 503 })
    await expect(gateway.requestHealthData('a1')).rejects.toMatchObject({ status: 503 })
    await expect(gateway.revokeConsent('a1')).rejects.toMatchObject({ status: 503 })
  })

  it('configured-but-unimplemented flows still refuse (no fake success)', async () => {
    const env = {
      ABDM_CLIENT_ID: 'id', ABDM_CLIENT_SECRET: 'secret',
      ABDM_GATEWAY_URL: 'https://gateway.example.invalid',
      ABDM_HIP_ID: 'hip', ABDM_HIU_ID: 'hiu',
    }
    const gateway = createAbdmGateway({ env })
    expect(gateway.config.configured).toBe(true)
    await expect(gateway.initiateLinkVerification('p1'))
      .rejects.toBeInstanceOf(AbdmNotImplementedError)
    await expect(gateway.requestHealthData('a1'))
      .rejects.toBeInstanceOf(AbdmNotImplementedError)
  })

  it('consent request sends payload and returns requestId only (not a grant)', async () => {
    const calls: { url: string; body: any }[] = []
    const fetchFn = async (url: any, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) })
      if (String(url).endsWith('/sessions')) {
        return { ok: true, status: 200, json: async () => ({ accessToken: 'tok', expiresIn: 900 }) }
      }
      return { ok: true, status: 202, json: async () => ({}) }
    }
    const env = {
      ABDM_CLIENT_ID: 'id', ABDM_CLIENT_SECRET: 'secret',
      ABDM_GATEWAY_URL: 'https://gateway.example.invalid/v0.5',
      ABDM_HIP_ID: 'hip', ABDM_HIU_ID: 'hiu-1',
    }
    const gateway = createAbdmGateway({ env, fetchFn: fetchFn as any })
    const result = await gateway.initiateConsentRequest({
      patientAbhaAddress: 'ramesh@abdm',
      purposeCode: 'CAREMGT', purposeText: 'Care management',
      hiTypes: ['Prescription'],
      dateRangeFrom: new Date('2026-01-01'), dateRangeTo: new Date('2026-12-01'),
      expiryAt: new Date(Date.now() + 86400_000),
      requesterName: 'Dr A', requesterIdentifierType: 'REGNO', requesterIdentifierValue: '123',
    })
    expect(result.requestId).toBeTruthy()
    const consentCall = calls.find((c) => c.url.endsWith('/consent-requests/init'))
    expect(consentCall?.body.consent.patient.id).toBe('ramesh@abdm')
    expect(consentCall?.body.consent.hiu.id).toBe('hiu-1')
    expect(consentCall?.body.requestId).toBe(result.requestId)
  })

  it('gateway error status propagates, never a fabricated success', async () => {
    const fetchFn = async (url: any) => String(url).endsWith('/sessions')
      ? { ok: true, status: 200, json: async () => ({ accessToken: 'tok' }) }
      : { ok: false, status: 401, json: async () => ({}) }
    const env = {
      ABDM_CLIENT_ID: 'id', ABDM_CLIENT_SECRET: 'secret',
      ABDM_GATEWAY_URL: 'https://gateway.example.invalid/v0.5',
      ABDM_HIP_ID: 'hip', ABDM_HIU_ID: 'hiu',
    }
    const gateway = createAbdmGateway({ env, fetchFn: fetchFn as any })
    await expect(gateway.initiateConsentRequest({
      patientAbhaAddress: 'ramesh@abdm', purposeCode: 'CAREMGT',
      purposeText: 'Care', hiTypes: ['Prescription'],
      dateRangeFrom: new Date(), dateRangeTo: new Date(),
      expiryAt: new Date(Date.now() + 86400_000),
      requesterName: 'Dr A', requesterIdentifierType: 'REGNO', requesterIdentifierValue: '1',
    })).rejects.toMatchObject({ code: 'ABDM_GATEWAY_ERROR', gatewayStatus: 401 })
  })

  it('buildConsentRequestPayload shape', () => {
    const payload = buildConsentRequestPayload({
      patientAbhaAddress: 'ramesh@abdm', purposeCode: 'CAREMGT',
      purposeText: 'Care', hiTypes: ['DiagnosticReport'],
      dateRangeFrom: new Date('2026-01-01T00:00:00Z'),
      dateRangeTo: new Date('2026-06-01T00:00:00Z'),
      expiryAt: new Date('2027-01-01T00:00:00Z'),
      requesterName: 'Dr A', requesterIdentifierType: 'REGNO', requesterIdentifierValue: '9',
    }, { requestId: 'req-1', hiuId: 'hiu-1', timestamp: new Date('2026-12-12T00:00:00Z') }) as any
    expect(payload.requestId).toBe('req-1')
    expect(payload.consent.permission.dataEraseAt).toBe('2027-01-01T00:00:00.000Z')
    expect(payload.consent.hiTypes).toEqual(['DiagnosticReport'])
  })
})

describe('consent artefact state machine', () => {
  it('allows the HIU happy path and retry', () => {
    expect(canConsentTransition('REQUESTED', 'GRANTED')).toBe(true)
    expect(canConsentTransition('GRANTED', 'DATA_FETCH_REQUESTED')).toBe(true)
    expect(canConsentTransition('DATA_FETCH_REQUESTED', 'DATA_RECEIVED')).toBe(true)
    expect(canConsentTransition('DATA_FETCH_REQUESTED', 'DATA_FETCH_FAILED')).toBe(true)
    expect(canConsentTransition('DATA_FETCH_FAILED', 'DATA_FETCH_REQUESTED')).toBe(true)
    expect(canConsentTransition('DATA_RECEIVED', 'REVOKED')).toBe(true)
  })

  it('terminal states cannot move; no skipping the grant', () => {
    expect(canConsentTransition('DENIED', 'GRANTED')).toBe(false)
    expect(canConsentTransition('REVOKED', 'GRANTED')).toBe(false)
    expect(canConsentTransition('EXPIRED', 'DATA_FETCH_REQUESTED')).toBe(false)
    expect(canConsentTransition('REQUESTED', 'DATA_RECEIVED')).toBe(false)
    expect(canConsentTransition('REQUESTED', 'DATA_FETCH_REQUESTED')).toBe(false)
    expect(() => assertConsentTransition('DENIED', 'GRANTED'))
      .toThrow(ConsentTransitionError)
  })

  it('expiry is computed, and usable fails closed', () => {
    const now = new Date('2026-12-12T00:00:00Z')
    const granted = {
      status: 'GRANTED', expiryAt: '2027-01-01T00:00:00Z',
      dateRangeFrom: '2026-01-01T00:00:00Z', dateRangeTo: '2026-12-01T00:00:00Z',
    }
    expect(effectiveConsentStatus(granted, now)).toBe('GRANTED')
    expect(isConsentUsable(granted, now)).toBe(true)
    expect(isConsentUsable(granted, now, new Date('2026-06-01'))).toBe(true)
    expect(isConsentUsable(granted, now, new Date('2025-06-01'))).toBe(false)

    const expired = { ...granted, expiryAt: '2026-12-01T00:00:00Z' }
    expect(effectiveConsentStatus(expired, now)).toBe('EXPIRED')
    expect(isConsentUsable(expired, now)).toBe(false)

    expect(isConsentUsable({ status: 'REQUESTED' }, now)).toBe(false)
    expect(isConsentUsable({ status: 'DENIED' }, now)).toBe(false)
    expect(isConsentUsable({ status: 'REVOKED' }, now)).toBe(false)
    // Terminal stored status is not rewritten by expiry computation.
    expect(effectiveConsentStatus({ status: 'REVOKED', expiryAt: '2020-01-01' }, now)).toBe('REVOKED')
  })
})
