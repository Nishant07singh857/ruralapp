// ASHA referral transition guard + offline sync idempotency (pure hissa).
import { describe, expect, it } from 'vitest'
import {
  canTransitionReferral,
  nextReferralStatuses,
  isReferralOpen,
  dedupeByClientId,
  planSync,
  REFERRAL_STATUSES,
} from '@/lib/asha'

describe('referral chain SENT -> SEEN -> LAB -> DISPENSED -> CLOSED', () => {
  it('aage ke kadam chalte hain', () => {
    expect(canTransitionReferral('SENT', 'SEEN')).toBe(true)
    expect(canTransitionReferral('SEEN', 'LAB')).toBe(true)
    expect(canTransitionReferral('LAB', 'DISPENSED')).toBe(true)
    expect(canTransitionReferral('DISPENSED', 'CLOSED')).toBe(true)
  })
  it('kadam chhodna chalta hai (doctor seedha band kar sakta hai)', () => {
    expect(canTransitionReferral('SENT', 'CLOSED')).toBe(true)
    expect(canTransitionReferral('SENT', 'LAB')).toBe(true)
  })
  it('peeche kabhi nahi', () => {
    expect(canTransitionReferral('SEEN', 'SENT')).toBe(false)
    expect(canTransitionReferral('LAB', 'SEEN')).toBe(false)
    expect(canTransitionReferral('DISPENSED', 'LAB')).toBe(false)
  })
  it('CLOSED ke baad kuch nahi', () => {
    for (const s of REFERRAL_STATUSES) expect(canTransitionReferral('CLOSED', s)).toBe(false)
  })
  it('wahi status dobara nahi, anjaan status nahi', () => {
    expect(canTransitionReferral('SENT', 'SENT')).toBe(false)
    expect(canTransitionReferral('SENT', 'BOGUS')).toBe(false)
    expect(canTransitionReferral('BOGUS', 'SEEN')).toBe(false)
  })
  it('nextReferralStatuses aur isReferralOpen', () => {
    expect(nextReferralStatuses('SENT')).toEqual(['SEEN', 'LAB', 'DISPENSED', 'CLOSED'])
    expect(nextReferralStatuses('CLOSED')).toEqual([])
    expect(isReferralOpen('SENT')).toBe(true)
    expect(isReferralOpen('DISPENSED')).toBe(true)
    expect(isReferralOpen('CLOSED')).toBe(false)
  })
})

describe('sync idempotency (clientId)', () => {
  const item = (clientId: string) => ({ clientId })

  it('batch ke andar duplicate clientId: pehla jeet-ta hai', () => {
    const out = dedupeByClientId([{ clientId: 'a', v: 1 }, { clientId: 'b', v: 2 }, { clientId: 'a', v: 3 }])
    expect(out).toEqual([{ clientId: 'a', v: 1 }, { clientId: 'b', v: 2 }])
  })

  it('planSync: server par maujood dobara create nahi hota', () => {
    const plan = planSync(['visit-1', 'visit-3'], [item('visit-1'), item('visit-2'), item('visit-3'), item('visit-2')])
    expect(plan.toCreate.map((i) => i.clientId)).toEqual(['visit-2'])
    expect(plan.alreadySynced.map((i) => i.clientId)).toEqual(['visit-1', 'visit-3'])
  })

  it('planSync: sab naya / sab purana / khaali', () => {
    expect(planSync([], [item('x')]).toCreate).toHaveLength(1)
    expect(planSync(['x'], [item('x')]).alreadySynced).toHaveLength(1)
    expect(planSync(['x'], [])).toEqual({ toCreate: [], alreadySynced: [] })
  })

  it('dobara sync ka plan khaali create deta hai (idempotent)', () => {
    const batch = [item('v1'), item('v2')]
    const first = planSync([], batch)
    const serverNow = first.toCreate.map((i) => i.clientId)
    const second = planSync(serverNow, batch)
    expect(second.toCreate).toEqual([])
    expect(second.alreadySynced).toHaveLength(2)
  })
})
