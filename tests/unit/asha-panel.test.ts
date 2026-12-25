import { describe, expect, it } from 'vitest'
import {
  allowedRolesForPath, buildViewPath, parseRoute, roleCanAccess, safeNextPath,
} from '@/lib/routes'
import { resolveLanding } from '@/lib/role-home'
import {
  buildSyncPayload, enqueue, isQueueableError, loadQueue, queueCount,
  removeFromQueue, type QueueStorage,
} from '@/components/app/asha/offline-queue'
import {
  evaluateDanger, hbncSchedule, referralStep, signsForKind, vitalsProblem,
} from '@/components/app/asha/logic'
import { dict as en } from '@/lib/i18n/en'
import { dict as hi } from '@/lib/i18n/hi'
import { dict as as_ } from '@/lib/i18n/as'

function memoryStorage(): QueueStorage {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v) },
    removeItem: (k) => { map.delete(k) },
  }
}

describe('ASHA panel routing (apna panel /asha, assisted barkarar)', () => {
  it('ASHA lands on /asha, not the pharmacy assisted screen', () => {
    const landing = resolveLanding({ roles: ['ASHA_WORKER'], primaryRole: 'ASHA_WORKER' })
    expect(landing.path).toBe('/asha')
    expect(landing.view).toBe('asha-home')
  })

  it('all 10 ASHA screens parse and build round-trip', () => {
    const cases: [string, string][] = [
      ['/asha', 'asha-home'],
      ['/asha/village', 'asha-village'],
      ['/asha/households/h1', 'asha-household'],
      ['/asha/mother/m1', 'asha-mother'],
      ['/asha/child/c1', 'asha-child'],
      ['/asha/visit', 'asha-visit'],
      ['/asha/danger', 'asha-danger'],
      ['/asha/referrals/new', 'asha-referral-new'],
      ['/asha/referrals', 'asha-referrals'],
      ['/asha/followup', 'asha-followup'],
    ]
    for (const [path, view] of cases) {
      expect(parseRoute(path), path).toMatchObject({ kind: 'app', view })
      expect(allowedRolesForPath(path), path).toEqual(['ASHA_WORKER'])
    }
    expect(buildViewPath('asha-household', { id: 'h1' })).toBe('/asha/households/h1')
    expect(buildViewPath('asha-mother', { id: 'm1', householdId: 'h1' }))
      .toBe('/asha/mother/m1?householdId=h1')
    expect(parseRoute('/asha/mother/m1', '?householdId=h1'))
      .toMatchObject({ view: 'asha-mother', params: { id: 'm1', householdId: 'h1' } })
  })

  it('ASHA keeps assisted ordering only — not the whole pharmacy shell', () => {
    expect(roleCanAccess('ASHA_WORKER', '/pharmacy/assisted')).toBe(true)
    expect(roleCanAccess('ASHA_WORKER', '/pharmacy')).toBe(false)
    expect(roleCanAccess('ASHA_WORKER', '/pharmacy/inventory')).toBe(false)
    expect(roleCanAccess('PHARMACIST', '/pharmacy/assisted')).toBe(true)
    expect(roleCanAccess('PATIENT', '/asha')).toBe(false)
    expect(safeNextPath('/pharmacy/assisted', 'ASHA_WORKER')).toBe('/pharmacy/assisted')
    expect(safeNextPath('/pharmacy/inventory', 'ASHA_WORKER')).toBe('/asha')
  })
})

describe('ASHA offline queue', () => {
  // Queue is AES-GCM encrypted at rest (D-16): async API + injected
  // in-memory device key (browser uses an IndexedDB-stored key).
  let sharedKey: Promise<CryptoKey> | null = null
  const sharedOpts = {
    keyProvider: () => {
      sharedKey ??= crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
      )
      return sharedKey
    },
  }

  it('enqueue dedupes by clientId and builds the sync payload', async () => {
    const storage = memoryStorage()
    await enqueue('visit', { clientId: 'v1', memberId: 'm1' }, storage, sharedOpts)
    await enqueue('visit', { clientId: 'v1', memberId: 'm1', systolic: 150 }, storage, sharedOpts)
    await enqueue('referral', { clientId: 'r1', memberId: 'm1', urgency: 'RED' }, storage, sharedOpts)
    expect(queueCount(storage)).toBe(2)
    const payload = buildSyncPayload(await loadQueue(storage, sharedOpts))
    expect(payload.visits).toHaveLength(1)
    expect(payload.visits[0].systolic).toBe(150)
    expect(payload.referrals).toHaveLength(1)
    await removeFromQueue(['v1', 'r1'], storage, sharedOpts)
    expect(queueCount(storage)).toBe(0)
  })

  it('only network/5xx failures queue; 4xx surfaces immediately', () => {
    expect(isQueueableError({ code: 'NETWORK_ERROR' })).toBe(true)
    expect(isQueueableError({ status: 503 })).toBe(true)
    expect(isQueueableError({ status: 400 })).toBe(false)
    expect(isQueueableError({ status: 403 })).toBe(false)
    expect(isQueueableError(null)).toBe(false)
  })

  it('corrupt storage reads as an empty queue, never a crash', async () => {
    const storage = memoryStorage()
    storage.setItem('swasth-asha-offline-queue-v1', '{not json')
    expect(await loadQueue(storage, sharedOpts)).toEqual([])
  })
})

describe('ASHA danger logic (laal/peela/hara, plan §3)', () => {
  it('any mother danger sign is RED; BP 140/90 is RED', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: ['bleeding'] }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], vitals: { systolic: 140, diastolic: 80 } }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], vitals: { systolic: 120, diastolic: 90 } }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], vitals: { systolic: 139, diastolic: 89 } }).result).toBe('GREEN')
  })

  it('high-risk mother without signs is YELLOW; newborn under 1.8kg is RED', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], highRisk: true }).result).toBe('YELLOW')
    expect(evaluateDanger({ kind: 'CHILD', signs: [], vitals: { weightKg: 1.7 } }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'CHILD', signs: ['not_feeding'] }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'CHILD', signs: [], vitals: { weightKg: 2.6 } }).result).toBe('GREEN')
  })

  it('wrong measurements are stopped (BP 300 roke)', () => {
    expect(vitalsProblem({ systolic: 300, diastolic: 90 })).toBe('bpInvalid')
    expect(vitalsProblem({ systolic: 90, diastolic: 120 })).toBe('bpInvalid')
    expect(vitalsProblem({ tempC: 50 })).toBe('tempInvalid')
    expect(vitalsProblem({ weightKg: -1 })).toBe('weightInvalid')
    expect(vitalsProblem({ systolic: 120, diastolic: 80, tempC: 37, weightKg: 55 })).toBeNull()
    expect(vitalsProblem({})).toBeNull()
  })

  it('sign catalogues differ for mother and newborn', () => {
    expect(signsForKind('MOTHER').map((s) => s.code)).toContain('reduced_baby_movement')
    expect(signsForKind('CHILD').map((s) => s.code)).toContain('chest_indrawing')
    expect(signsForKind('CHILD').map((s) => s.code)).not.toContain('water_leaking')
  })

  it('HBNC days 3/7/14/21/28/42: done/due/upcoming from real visits', () => {
    const dob = '2026-12-01'
    const now = new Date('2026-12-15T10:00:00')
    const schedule = hbncSchedule(dob, ['2026-12-04', '2026-12-08'], now)
    expect(schedule.map((s) => s.day)).toEqual([3, 7, 14, 21, 28, 42])
    expect(schedule[0].state).toBe('done')
    expect(schedule[1].state).toBe('done')
    expect(schedule[2].state).toBe('due') // din 14 = 15 Dec, visit nahi
    expect(schedule[3].state).toBe('upcoming')
  })

  it('referral status spellings map onto the five chain steps', () => {
    expect(referralStep('SENT')).toBe('SENT')
    expect(referralStep('SEEN')).toBe('SEEN')
    expect(referralStep('LAB_DONE')).toBe('LAB')
    expect(referralStep('DISPENSED')).toBe('DISPENSED')
    expect(referralStep('CLOSED')).toBe('CLOSED')
    expect(referralStep(null)).toBe('SENT')
  })
})

describe('ASHA i18n (en/hi parity, as machine draft)', () => {
  it('every asha.* key exists in en, hi and as with matching placeholders', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('asha.'))
    expect(keys.length).toBeGreaterThan(150)
    for (const key of keys) {
      expect(hi[key], `hi ${key}`).toBeTruthy()
      expect(as_[key], `as ${key}`).toBeTruthy()
      const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()
      expect(placeholders(hi[key]), `hi placeholders ${key}`).toEqual(placeholders(en[key]))
      expect(placeholders(as_[key]), `as placeholders ${key}`).toEqual(placeholders(en[key]))
    }
  })
})
