import { describe, expect, it } from 'vitest'
import {
  applyProFilter, countBy, defaultModeForRole, parseUiMode,
  proNavTarget, statusOptions, uiModeStorageKey,
} from '@/lib/ui-mode'

describe('ui-mode defaults', () => {
  it('patients/family start Simple, partners/admin Pro', () => {
    expect(defaultModeForRole('PATIENT')).toBe('simple')
    expect(defaultModeForRole('FAMILY_MEMBER')).toBe('simple')
    for (const r of ['PHARMACY_ADMIN','PHARMACIST','DOCTOR','LAB_ADMIN','DELIVERY_PARTNER','ADMIN','SUPER_ADMIN'])
      expect(defaultModeForRole(r)).toBe('pro')
    expect(defaultModeForRole(null)).toBe('simple')
  })
  it('parses persisted value, rejects junk, keys per user', () => {
    expect(parseUiMode('pro')).toBe('pro')
    expect(parseUiMode('simple')).toBe('simple')
    expect(parseUiMode('dense')).toBeNull()
    expect(uiModeStorageKey('u1')).not.toBe(uiModeStorageKey('u2'))
    expect(uiModeStorageKey(null)).toContain('device')
  })
})

const rows = [
  { name: 'Paracetamol', status: 'OPEN', at: '2026-12-10T10:00:00Z' },
  { name: 'Azithromycin', status: 'RESPONDED', at: '2026-12-12T10:00:00Z' },
  { name: 'paracetamol syrup', status: 'OPEN', at: '2026-12-11T10:00:00Z' },
]
const opts = { text: (r: typeof rows[number]) => r.name, statusOf: (r: typeof rows[number]) => r.status,
  dateOf: (r: typeof rows[number]) => r.at, nameOf: (r: typeof rows[number]) => r.name }

describe('applyProFilter', () => {
  it('searches case-insensitively, filters status, sorts newest', () => {
    expect(applyProFilter(rows, { ...opts, query: 'PARA' }).map(r => r.name))
      .toEqual(['paracetamol syrup', 'Paracetamol'])
    expect(applyProFilter(rows, { ...opts, status: 'OPEN' })).toHaveLength(2)
    expect(applyProFilter(rows, { ...opts, sort: 'oldest' })[0].name).toBe('Paracetamol')
    expect(applyProFilter(rows, { ...opts, sort: 'name' })[0].name).toBe('Azithromycin')
    expect(applyProFilter(rows, { ...opts, query: 'zzz' })).toEqual([])
  })
  it('statusOptions + countBy feed toolbar/chart', () => {
    expect(statusOptions(rows, r => r.status)).toEqual(['OPEN', 'RESPONDED'])
    expect(countBy(rows, r => r.status)).toEqual([
      { label: 'OPEN', value: 2 }, { label: 'RESPONDED', value: 1 }])
  })
})

describe('pro keyboard nav', () => {
  it('g+key targets are role-scoped', () => {
    expect(proNavTarget('PHARMACY_ADMIN', 'i')).toBe('ph-inventory')
    expect(proNavTarget('DOCTOR', 'a')).toBe('doc-appointments')
    expect(proNavTarget('ADMIN', 'u')).toBe('admin-users')
    expect(proNavTarget('PATIENT', 'i')).toBeNull()
    expect(proNavTarget(null, 'h')).toBeNull()
  })
})
