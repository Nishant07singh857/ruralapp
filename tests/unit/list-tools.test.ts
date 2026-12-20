import { describe, expect, it } from 'vitest'
import {
  applyListFilter, countBy, navShortcutTarget, statusOptions,
} from '@/lib/list-tools'
import { readFileSync } from 'node:fs'

describe('no Simple/Pro mode switch', () => {
  it('toggle UI and mode logic are gone, one premium style for all', () => {
    const shell = readFileSync('src/components/app/app-shell.tsx', 'utf8')
    const topbar = readFileSync('src/components/app/layout/topbar.tsx', 'utf8')
    const tools = readFileSync('src/components/app/common/list-tools.tsx', 'utf8')
    for (const src of [shell, topbar, tools]) {
      expect(src).not.toContain('ModeToggle')
      expect(src).not.toContain('useUiMode')
    }
    // Night mode lives in the top header instead.
    expect(topbar).toContain('Night mode')
  })
})

const rows = [
  { name: 'Paracetamol', status: 'OPEN', at: '2026-12-10T10:00:00Z' },
  { name: 'Azithromycin', status: 'RESPONDED', at: '2026-12-12T10:00:00Z' },
  { name: 'paracetamol syrup', status: 'OPEN', at: '2026-12-11T10:00:00Z' },
]
const opts = { text: (r: typeof rows[number]) => r.name, statusOf: (r: typeof rows[number]) => r.status,
  dateOf: (r: typeof rows[number]) => r.at, nameOf: (r: typeof rows[number]) => r.name }

describe('applyListFilter', () => {
  it('searches case-insensitively, filters status, sorts newest', () => {
    expect(applyListFilter(rows, { ...opts, query: 'PARA' }).map(r => r.name))
      .toEqual(['paracetamol syrup', 'Paracetamol'])
    expect(applyListFilter(rows, { ...opts, status: 'OPEN' })).toHaveLength(2)
    expect(applyListFilter(rows, { ...opts, sort: 'oldest' })[0].name).toBe('Paracetamol')
    expect(applyListFilter(rows, { ...opts, sort: 'name' })[0].name).toBe('Azithromycin')
    expect(applyListFilter(rows, { ...opts, query: 'zzz' })).toEqual([])
  })
  it('statusOptions + countBy feed toolbar/chart', () => {
    expect(statusOptions(rows, r => r.status)).toEqual(['OPEN', 'RESPONDED'])
    expect(countBy(rows, r => r.status)).toEqual([
      { label: 'OPEN', value: 2 }, { label: 'RESPONDED', value: 1 }])
  })
})

describe('keyboard nav', () => {
  it('g+key targets are role-scoped', () => {
    expect(navShortcutTarget('PHARMACY_ADMIN', 'i')).toBe('ph-inventory')
    expect(navShortcutTarget('DOCTOR', 'a')).toBe('doc-appointments')
    expect(navShortcutTarget('ADMIN', 'u')).toBe('admin-users')
    expect(navShortcutTarget('PATIENT', 'i')).toBeNull()
    expect(navShortcutTarget(null, 'h')).toBeNull()
  })
})
