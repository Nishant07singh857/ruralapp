import { describe, expect, it } from 'vitest'
import {
  consultPhase, consultCapabilities, hasConsultConsent, videoProviderConfig,
  consultRoomName,
} from '@/lib/consult'
import {
  assistedPayloadHash, assistedState, assistedVerifyPrecheck, isAssistantRole,
} from '@/lib/assisted-ordering'

const appt = (status: string, minsFromNow: number) => ({
  status,
  scheduledAt: new Date(Date.now() + minsFromNow * 60_000),
  durationMin: 30,
  type: 'VIDEO',
})

describe('consult state machine', () => {
  it('waiting before window, open inside, ended after', () => {
    expect(consultPhase(appt('CONFIRMED', 60))).toBe('WAITING')
    expect(consultPhase(appt('CONFIRMED', 5))).toBe('OPEN') // 10-min early join
    expect(consultPhase(appt('IN_PROGRESS', -20))).toBe('OPEN')
    expect(consultPhase(appt('CONFIRMED', -60))).toBe('ENDED')
    expect(consultPhase(appt('CANCELLED', 0))).toBe('CANCELLED')
    expect(consultPhase(appt('COMPLETED', 0))).toBe('ENDED')
  })

  it('doctor join starts consult; prescription only in/after consult', () => {
    expect(consultCapabilities(appt('CONFIRMED', 0), 'DOCTOR').startsConsult).toBe(true)
    expect(consultCapabilities(appt('IN_PROGRESS', 0), 'DOCTOR').startsConsult).toBe(false)
    expect(consultCapabilities(appt('CONFIRMED', 0), 'DOCTOR').canIssuePrescription).toBe(false)
    expect(consultCapabilities(appt('IN_PROGRESS', 0), 'DOCTOR').canIssuePrescription).toBe(true)
    expect(consultCapabilities(appt('IN_PROGRESS', 0), 'PATIENT').canIssuePrescription).toBe(false)
  })

  it('chat before + 24h follow-up after completion, then closed', () => {
    expect(consultCapabilities(appt('SCHEDULED', 120), 'PATIENT').canChat).toBe(true)
    const done = { status: 'COMPLETED', scheduledAt: new Date(Date.now() - 2 * 3600_000), durationMin: 30, type: 'VIDEO' }
    expect(consultCapabilities(done, 'PATIENT').canChat).toBe(true)
    const old = { ...done, scheduledAt: new Date(Date.now() - 48 * 3600_000) }
    expect(consultCapabilities(old, 'PATIENT').canChat).toBe(false)
  })

  it('CHAT/IN_PERSON appointments have no video join', () => {
    expect(consultCapabilities({ ...appt('CONFIRMED', 0), type: 'CHAT' }, 'PATIENT').canJoinVideo).toBe(false)
  })
})

describe('consult consent', () => {
  const row = { granteeId: 'doc1', granteeType: 'DOCTOR', scope: 'CONSULT', status: 'ACTIVE', expiresAt: null, revokedAt: null }
  it('accepts active CONSULT/HEALTH_RECORDS/ALL for that doctor only', () => {
    expect(hasConsultConsent([row], 'doc1')).toBe(true)
    expect(hasConsultConsent([{ ...row, scope: 'ALL' }], 'doc1')).toBe(true)
    expect(hasConsultConsent([row], 'doc2')).toBe(false)
    expect(hasConsultConsent([{ ...row, scope: 'MARKETING' }], 'doc1')).toBe(false)
  })
  it('revoked/expired consent does not count', () => {
    expect(hasConsultConsent([{ ...row, status: 'REVOKED', revokedAt: new Date() }], 'doc1')).toBe(false)
    expect(hasConsultConsent([{ ...row, expiresAt: new Date(Date.now() - 1000) }], 'doc1')).toBe(false)
  })
})

describe('video provider config (env-gated, fail-closed)', () => {
  it('unset = chat-only none', () => {
    expect(videoProviderConfig({}).provider).toBe('none')
  })
  it('daily needs key + valid domain', () => {
    expect(videoProviderConfig({ CONSULT_VIDEO_PROVIDER: 'daily' }).provider).toBe('none')
    expect(videoProviderConfig({ CONSULT_VIDEO_PROVIDER: 'daily', DAILY_API_KEY: 'k', DAILY_DOMAIN: 'evil.com' }).provider).toBe('none')
    expect(videoProviderConfig({ CONSULT_VIDEO_PROVIDER: 'daily', DAILY_API_KEY: 'k', DAILY_DOMAIN: 'swasth.daily.co' }).provider).toBe('daily')
  })
  it('jitsi needs JWT secret or explicit public opt-in', () => {
    expect(videoProviderConfig({ CONSULT_VIDEO_PROVIDER: 'jitsi', CONSULT_JITSI_DOMAIN: 'meet.jit.si' }).provider).toBe('none')
    expect(videoProviderConfig({ CONSULT_VIDEO_PROVIDER: 'jitsi', CONSULT_JITSI_DOMAIN: 'meet.jit.si', CONSULT_ALLOW_PUBLIC_JITSI: 'true' }).provider).toBe('jitsi')
    expect(videoProviderConfig({ CONSULT_VIDEO_PROVIDER: 'jitsi', CONSULT_JITSI_DOMAIN: 'meet.example.in', JITSI_JWT_SECRET: 's' }).provider).toBe('jitsi')
  })
  it('room name is derived from unguessable appointment id', () => {
    expect(consultRoomName('clx123abc')).toBe('swasth-clx123abc')
  })
})

describe('assisted ordering consent', () => {
  const payload = { patientId: 'p1', medicineName: 'Paracetamol', quantity: 2, pincode: '226001' }
  const otp = {
    payloadHash: assistedPayloadHash(payload),
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    attempts: 0,
    consumedAt: null,
  }
  it('assistant roles only', () => {
    expect(isAssistantRole('ASHA_WORKER')).toBe(true)
    expect(isAssistantRole('PHARMACIST')).toBe(true)
    expect(isAssistantRole('PATIENT')).toBe(false)
    expect(isAssistantRole('DOCTOR')).toBe(false)
  })
  it('payload hash binds medicine/quantity/patient', () => {
    expect(assistedPayloadHash(payload)).not.toBe(assistedPayloadHash({ ...payload, quantity: 5 }))
    expect(assistedPayloadHash(payload)).not.toBe(assistedPayloadHash({ ...payload, medicineName: 'Morphine' }))
    expect(assistedPayloadHash(payload)).toBe(assistedPayloadHash({ ...payload, medicineName: ' paracetamol ' }))
  })
  it('state machine: pending -> locked/expired/consented/cancelled', () => {
    expect(assistedState('PENDING_CONSENT', otp)).toBe('PENDING_CONSENT')
    expect(assistedState('PENDING_CONSENT', { ...otp, attempts: 5 })).toBe('LOCKED')
    expect(assistedState('PENDING_CONSENT', { ...otp, expiresAt: new Date(Date.now() - 1).toISOString() })).toBe('EXPIRED')
    expect(assistedState('OPEN', otp)).toBe('CONSENTED')
    expect(assistedState('CANCELLED', otp)).toBe('CANCELLED')
  })
  it('precheck rejects changed payload, lock, expiry, replay', () => {
    expect(assistedVerifyPrecheck('PENDING_CONSENT', otp, otp.payloadHash).ok).toBe(true)
    expect(assistedVerifyPrecheck('PENDING_CONSENT', otp, 'different')).toMatchObject({ ok: false, code: 'CONSENT_PAYLOAD_CHANGED' })
    expect(assistedVerifyPrecheck('PENDING_CONSENT', { ...otp, attempts: 9 }, otp.payloadHash)).toMatchObject({ code: 'OTP_LOCKED' })
    expect(assistedVerifyPrecheck('OPEN', otp, otp.payloadHash)).toMatchObject({ code: 'ALREADY_CONSENTED' })
  })
})
