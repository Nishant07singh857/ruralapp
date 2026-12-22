import { describe, expect, it } from 'vitest'
import {
  parsePositiveRupees, parseTemperatureC, parseIntInRange,
  validateCouponForm, licenceApproveBlockers, fileProblem,
  isValidIndianMobile, isValidPincode,
} from '@/components/app/common/validate'
import { normalizeResult } from '@/components/app/asha/types'
import { seriesDeltaPct } from '@/components/app/admin/shared'

describe('blank is never zero (lab price / cold-chain P0)', () => {
  it('empty price invalid', () => {
    expect(parsePositiveRupees('')).toBeNull()
    expect(parsePositiveRupees('  ')).toBeNull()
    expect(parsePositiveRupees('0')).toBeNull()
    expect(parsePositiveRupees('-5')).toBeNull()
    expect(parsePositiveRupees('999999', 100_000)).toBeNull()
    expect(parsePositiveRupees('499')).toBe(499)
    expect(parsePositiveRupees('1.2.3')).toBeNull()
  })
  it('empty temperature invalid, range enforced', () => {
    expect(parseTemperatureC('')).toBeNull()
    expect(parseTemperatureC('-50')).toBeNull()
    expect(parseTemperatureC('100')).toBeNull()
    expect(parseTemperatureC('4.5')).toBe(4.5)
    expect(parseTemperatureC('0')).toBe(0)
  })
  it('int range (experiments rollout)', () => {
    expect(parseIntInRange('', 0, 100)).toBeNull()
    expect(parseIntInRange('500', 0, 100)).toBeNull()
    expect(parseIntInRange('-1', 0, 100)).toBeNull()
    expect(parseIntInRange('50', 0, 100)).toBe(50)
  })
})

describe('coupon validation (P0 500% off)', () => {
  const base = {
    code: 'SAVE10', type: 'PERCENTAGE', value: '10', maxDiscount: '200',
    minOrder: '0', validFrom: '2026-12-21', validUntil: '2027-01-21',
    usageLimit: '100', perUserLimit: '2', pharmacyId: '',
  }
  const now = new Date('2026-12-21T10:00:00')
  it('valid passes', () => expect(validateCouponForm(base, now)).toBeNull())
  it('500% rejected', () => expect(validateCouponForm({ ...base, value: '500' }, now)).toBe('value'))
  it('flat zero rejected', () => expect(validateCouponForm({ ...base, type: 'FLAT', value: '0' }, now)).toBe('value'))
  it('past expiry rejected', () => expect(validateCouponForm({ ...base, validUntil: '2026-12-20' }, now)).toBe('dates'))
  it('per-user > usage rejected', () => expect(validateCouponForm({ ...base, perUserLimit: '200' }, now)).toBe('perUserLimit'))
  it('bad pharmacy uuid rejected', () => expect(validateCouponForm({ ...base, pharmacyId: 'abc' }, now)).toBe('pharmacyId'))
})

describe('licence approval blockers (P0)', () => {
  const now = new Date('2026-12-21T10:00:00')
  it('complete licence passes', () => {
    expect(licenceApproveBlockers({ licenceNumber: 'DL-1', documentUrl: '/x.pdf', expiresAt: '2027-01-01' }, now)).toEqual([])
  })
  it('expired/no-doc/no-number blocked', () => {
    expect(licenceApproveBlockers({ licenceNumber: '', documentUrl: '', expiresAt: '2020-01-01' }, now))
      .toEqual(['number', 'document', 'expired'])
    expect(licenceApproveBlockers({}, now)).toContain('expiryMissing')
  })
})

describe('file guard', () => {
  it('svg rejected as photo, oversize rejected', () => {
    expect(fileProblem({ size: 100, type: 'image/svg+xml', name: 'x.svg' }, { kinds: ['image'] })).toBe('type')
    expect(fileProblem({ size: 99 * 1024 * 1024, type: 'image/png', name: 'x.png' })).toBe('size')
    expect(fileProblem({ size: 100, type: 'application/pdf', name: 'r.pdf' }, { kinds: ['pdf', 'image'] })).toBeNull()
  })
  it('phone/pincode', () => {
    expect(isValidIndianMobile('9876543210')).toBe(true)
    expect(isValidIndianMobile('12345')).toBe(false)
    expect(isValidPincode('122001')).toBe(true)
    expect(isValidPincode('0123')).toBe(false)
  })
})

describe('ASHA unknown result is never GREEN (P0)', () => {
  it('known spellings map, unknown/negated -> null', () => {
    expect(normalizeResult('GREEN')).toBe('GREEN')
    expect(normalizeResult('RED')).toBe('RED')
    expect(normalizeResult('')).toBeNull()
    expect(normalizeResult(null)).toBeNull()
    expect(normalizeResult('NOT_GREEN')).toBeNull()
    expect(normalizeResult('ABNORMAL')).toBeNull()
    expect(normalizeResult('something-else')).toBeNull()
  })
})

describe('seriesDelta equal halves', () => {
  it('7-day series compares 3 vs 3, not 3 vs 4', () => {
    // last 6: [10,10,10] vs [20,20,20] = +100%
    expect(seriesDeltaPct([999, 10, 10, 10, 20, 20, 20])).toBe(100)
    expect(seriesDeltaPct([0, 0, 5])).toBeNull()
  })
})
