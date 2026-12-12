import { describe, expect, it } from 'vitest'
import {
  getInsuranceConfig, createInsuranceProvider, InsuranceNotConfiguredError,
  effectivePolicyStatus, isPolicyInForce, maskPolicyNumber, policyLast4,
  canPreAuthTransition, canClaimTransition, assertPreAuthTransition,
  assertClaimTransition, InsuranceTransitionError, canRecordDecision,
  classifyApproval, validateApprovedAmount, requiredDocumentsFor,
  checklistStatus,
} from '@/lib/insurance'

describe('insurance fail-closed config', () => {
  it('reports missing vars and defaults the private bucket', () => {
    const config = getInsuranceConfig({})
    expect(config.configured).toBe(false)
    expect(config.missing).toContain('INSURANCE_TPA_API_KEY')
    expect(config.documentsBucket).toBe('insurance-docs')
    expect(config.callbackConfigured).toBe(false)
  })

  it('eligibility/pre-auth/claim all throw 503 when unconfigured', async () => {
    const provider = createInsuranceProvider({ env: {} })
    await expect(provider.checkEligibility({ insurerCode: 'X', policyNumber: 'P1' }))
      .rejects.toBeInstanceOf(InsuranceNotConfiguredError)
    await expect(provider.submitPreAuth({
      insurerCode: 'X', policyNumber: 'P1', estimatedAmountPaise: 1000,
      treatmentSummary: 'Surgery',
    })).rejects.toMatchObject({ status: 503 })
    await expect(provider.submitClaim({
      insurerCode: 'X', policyNumber: 'P1', claimedAmountPaise: 1000,
      claimType: 'CASHLESS',
    })).rejects.toMatchObject({ status: 503 })
  })
})

describe('provider response strictness (no fake success)', () => {
  const env = {
    INSURANCE_TPA_PROVIDER: 'test-tpa',
    INSURANCE_TPA_BASE_URL: 'https://tpa.example.invalid',
    INSURANCE_TPA_API_KEY: 'key',
  }

  it('parses a well-formed eligibility response', async () => {
    const fetchFn = async () => ({
      ok: true, status: 200,
      json: async () => ({ eligible: true, reference: 'ELG-1', sumInsuredPaise: 50000000 }),
    })
    const provider = createInsuranceProvider({ env, fetchFn: fetchFn as any })
    const result = await provider.checkEligibility({ insurerCode: 'X', policyNumber: 'P1' })
    expect(result).toEqual({
      eligible: true, reference: 'ELG-1', sumInsuredPaise: 50000000, validTo: null,
    })
  })

  it('malformed eligibility response is an error, never eligible-by-default', async () => {
    const fetchFn = async () => ({
      ok: true, status: 200, json: async () => ({ status: 'ok' }),
    })
    const provider = createInsuranceProvider({ env, fetchFn: fetchFn as any })
    await expect(provider.checkEligibility({ insurerCode: 'X', policyNumber: 'P1' }))
      .rejects.toMatchObject({ code: 'INSURANCE_PROVIDER_ERROR' })
  })

  it('submission without a reference is not confirmed', async () => {
    const fetchFn = async () => ({ ok: true, status: 200, json: async () => ({}) })
    const provider = createInsuranceProvider({ env, fetchFn: fetchFn as any })
    await expect(provider.submitClaim({
      insurerCode: 'X', policyNumber: 'P1', claimedAmountPaise: 1000,
      claimType: 'REIMBURSEMENT',
    })).rejects.toMatchObject({ code: 'INSURANCE_PROVIDER_ERROR' })
  })

  it('provider HTTP error propagates', async () => {
    const fetchFn = async () => ({ ok: false, status: 502, json: async () => ({}) })
    const provider = createInsuranceProvider({ env, fetchFn: fetchFn as any })
    await expect(provider.submitPreAuth({
      insurerCode: 'X', policyNumber: 'P1', estimatedAmountPaise: 1000,
      treatmentSummary: 'Surgery',
    })).rejects.toMatchObject({ providerStatus: 502 })
  })
})

describe('policy status + masking', () => {
  const now = new Date('2026-12-12T00:00:00Z')
  it('ACTIVE past validTo reads EXPIRED; in-force respects window', () => {
    const policy = { status: 'ACTIVE', validFrom: '2026-01-01', validTo: '2026-12-31' }
    expect(effectivePolicyStatus(policy, now)).toBe('ACTIVE')
    expect(isPolicyInForce(policy, now)).toBe(true)
    expect(effectivePolicyStatus({ ...policy, validTo: '2026-12-01' }, now)).toBe('EXPIRED')
    expect(isPolicyInForce({ ...policy, validTo: '2026-12-01' }, now)).toBe(false)
    expect(isPolicyInForce({ ...policy, validFrom: '2027-01-01' }, now)).toBe(false)
    expect(isPolicyInForce({ ...policy, status: 'CANCELLED' }, now)).toBe(false)
  })

  it('masks policy number to last 4', () => {
    expect(policyLast4('POL-1234-5678')).toBe('5678')
    expect(maskPolicyNumber('5678')).toBe('••••5678')
    expect(maskPolicyNumber(null)).toBe('••••••••')
  })
})

describe('pre-auth state machine', () => {
  it('happy path incl. query + resubmit', () => {
    expect(canPreAuthTransition('DRAFT', 'SUBMITTED')).toBe(true)
    expect(canPreAuthTransition('SUBMITTED', 'QUERIED')).toBe(true)
    expect(canPreAuthTransition('QUERIED', 'SUBMITTED')).toBe(true)
    expect(canPreAuthTransition('SUBMITTED', 'APPROVED')).toBe(true)
    expect(canPreAuthTransition('QUERIED', 'PARTIALLY_APPROVED')).toBe(true)
    expect(canPreAuthTransition('DRAFT', 'CANCELLED')).toBe(true)
  })

  it('no decision before submission; decisions are terminal', () => {
    expect(canPreAuthTransition('DRAFT', 'APPROVED')).toBe(false)
    expect(canPreAuthTransition('DRAFT', 'REJECTED')).toBe(false)
    expect(canPreAuthTransition('APPROVED', 'REJECTED')).toBe(false)
    expect(canPreAuthTransition('REJECTED', 'SUBMITTED')).toBe(false)
    expect(canPreAuthTransition('CANCELLED', 'SUBMITTED')).toBe(false)
    expect(() => assertPreAuthTransition('DRAFT', 'APPROVED'))
      .toThrow(InsuranceTransitionError)
  })
})

describe('claim state machine', () => {
  it('happy path to settlement and closure', () => {
    expect(canClaimTransition('DRAFT', 'SUBMITTED')).toBe(true)
    expect(canClaimTransition('SUBMITTED', 'UNDER_REVIEW')).toBe(true)
    expect(canClaimTransition('UNDER_REVIEW', 'QUERIED')).toBe(true)
    expect(canClaimTransition('QUERIED', 'UNDER_REVIEW')).toBe(true)
    expect(canClaimTransition('UNDER_REVIEW', 'PARTIALLY_APPROVED')).toBe(true)
    expect(canClaimTransition('PARTIALLY_APPROVED', 'SETTLED')).toBe(true)
    expect(canClaimTransition('SETTLED', 'CLOSED')).toBe(true)
    expect(canClaimTransition('REJECTED', 'CLOSED')).toBe(true)
  })

  it('no skipping review/settlement; terminal states locked', () => {
    expect(canClaimTransition('DRAFT', 'APPROVED')).toBe(false)
    expect(canClaimTransition('DRAFT', 'SETTLED')).toBe(false)
    expect(canClaimTransition('APPROVED', 'CLOSED')).toBe(false)
    expect(canClaimTransition('REJECTED', 'SETTLED')).toBe(false)
    expect(canClaimTransition('CLOSED', 'SUBMITTED')).toBe(false)
    expect(canClaimTransition('SUBMITTED', 'CANCELLED')).toBe(false)
    expect(() => assertClaimTransition('CLOSED', 'DRAFT'))
      .toThrow(InsuranceTransitionError)
  })
})

describe('decision honesty', () => {
  it('only TPA callback or admin-manual may record decisions', () => {
    expect(canRecordDecision('TPA_CALLBACK')).toBe(true)
    expect(canRecordDecision('ADMIN_MANUAL')).toBe(true)
    expect(canRecordDecision('PATIENT')).toBe(false)
    expect(canRecordDecision('SYSTEM')).toBe(false)
  })

  it('approval label is re-derived from amounts', () => {
    expect(classifyApproval(100000, 100000)).toBe('APPROVED')
    expect(classifyApproval(100000, 150000)).toBe('APPROVED')
    expect(classifyApproval(100000, 60000)).toBe('PARTIALLY_APPROVED')
    expect(classifyApproval(100000, 0)).toBe('REJECTED')
    expect(classifyApproval(100000, -5)).toBe('REJECTED')
    expect(classifyApproval(100000, Number.NaN)).toBe('REJECTED')
  })

  it('approved amount cannot exceed requested or be fractional', () => {
    expect(validateApprovedAmount(100000, 100000)).toBeNull()
    expect(validateApprovedAmount(100000, 0)).toBeNull()
    expect(validateApprovedAmount(100000, 100001)).toMatch(/exceed/)
    expect(validateApprovedAmount(100000, 10.5)).toMatch(/integer/)
    expect(validateApprovedAmount(100000, -1)).toMatch(/integer/)
  })
})

describe('document checklist', () => {
  it('reimbursement medicine claim needs payment + bank docs', () => {
    const required = requiredDocumentsFor({ claimType: 'REIMBURSEMENT', serviceType: 'MEDICINE' })
    expect(required).toContain('PRESCRIPTION')
    expect(required).toContain('PAYMENT_RECEIPT')
    expect(required).toContain('BANK_DETAILS')
    expect(required).toContain('INVOICE_BILL')
  })

  it('cashless hospital claim with pre-auth needs discharge + approval letter', () => {
    const required = requiredDocumentsFor({
      claimType: 'CASHLESS', serviceType: 'HOSPITAL', hasPreAuthApproval: true,
    })
    expect(required).toContain('DISCHARGE_SUMMARY')
    expect(required).toContain('PREAUTH_APPROVAL')
    expect(required).not.toContain('BANK_DETAILS')
    const noPreAuth = requiredDocumentsFor({ claimType: 'CASHLESS', serviceType: 'HOSPITAL' })
    expect(noPreAuth).not.toContain('PREAUTH_APPROVAL')
  })

  it('checklist status reports missing precisely', () => {
    const ctx = { claimType: 'REIMBURSEMENT', serviceType: 'LAB' } as const
    const partial = checklistStatus(ctx, ['POLICY_CARD', 'ID_PROOF'])
    expect(partial.complete).toBe(false)
    expect(partial.missing).toContain('LAB_REPORT')
    expect(partial.present).toEqual(expect.arrayContaining(['POLICY_CARD', 'ID_PROOF']))

    const full = checklistStatus(ctx, partial.required)
    expect(full.complete).toBe(true)
    expect(full.missing).toEqual([])
  })
})
