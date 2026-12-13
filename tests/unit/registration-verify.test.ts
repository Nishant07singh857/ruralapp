import { describe, expect, it } from 'vitest'
import {
  evaluateDeliveryVerifyTransition, evaluateVerifyTransition, inactiveLoginState,
} from '@/lib/registration-verify'

describe('registration verify transitions', () => {
  it('pending pharmacy/doctor/lab can be approved or rejected', () => {
    expect(evaluateVerifyTransition('PENDING', 'APPROVED').ok).toBe(true)
    expect(evaluateVerifyTransition('PENDING', 'REJECTED').ok).toBe(true)
  })
  it('already-decided requests cannot flip (live partner stays live)', () => {
    for (const s of ['APPROVED', 'REJECTED']) {
      const r = evaluateVerifyTransition(s, s === 'APPROVED' ? 'REJECTED' : 'APPROVED')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.status).toBe(409)
    }
  })
  it('missing request is 404, not a 500', () => {
    const r = evaluateVerifyTransition(null, 'APPROVED')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.status).toBe(404)
  })
  it('delivery: only inactive partner with profile is pending', () => {
    expect(evaluateDeliveryVerifyTransition({ role: 'DELIVERY_PARTNER', active: false, hasProfile: true }).ok).toBe(true)
    // arbitrary user id must never be toggled via the delivery kind
    expect(evaluateDeliveryVerifyTransition({ role: 'ADMIN', active: true, hasProfile: false }).ok).toBe(false)
    expect(evaluateDeliveryVerifyTransition({ role: 'PATIENT', active: false, hasProfile: false }).ok).toBe(false)
    const active = evaluateDeliveryVerifyTransition({ role: 'DELIVERY_PARTNER', active: true, hasProfile: true })
    expect(active.ok).toBe(false)
    if (!active.ok) expect(active.status).toBe(409)
    expect(evaluateDeliveryVerifyTransition(null).ok).toBe(false)
  })
  it('pending state revealed only after correct password', () => {
    expect(inactiveLoginState(false)).toBeNull()
    expect(inactiveLoginState(true)?.code).toBe('ACCOUNT_PENDING_VERIFICATION')
  })
})
