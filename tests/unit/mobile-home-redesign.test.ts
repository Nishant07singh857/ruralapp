import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Owner mobile rules (2026-12-29): bottom nav icon+name with the
// selected item filled green, never a "More" item, remaining
// sections from the three-line drawer; mobile hero is one promise
// + one search action. Laptop chrome must stay untouched.
const chrome = readFileSync('src/app/(public)/public-chrome.tsx', 'utf8')
const home = readFileSync('src/app/(public)/home-sections-view.tsx', 'utf8')

describe('mobile home redesign', () => {
  it('phone bottom nav: four mains, selected filled green, no More', () => {
    expect(chrome).toContain('fixed inset-x-0 bottom-0')
    expect(chrome).toContain("active ? 'bg-sw-forest text-white")
    expect(chrome).not.toMatch(/label: t\('[^']*more/i)
  })

  it('three-line drawer holds home and every remaining section', () => {
    expect(chrome).toContain('setDrawer(true)')
    expect(chrome).toContain('role="dialog"')
    expect(chrome).toContain('...nav')
  })

  it('bottom nav and drawer are phone-only (laptop untouched)', () => {
    expect(chrome).toContain('lg:hidden')
    expect(chrome).toContain('hidden border-b border-sw-hairline/70')
  })

  it('mobile hero: emerald panel, one search, trust row', () => {
    expect(home).toContain('max-sm:rounded-[1.75rem]')
    expect(home).toContain("t('pub2.why1.t')")
    expect(home).toContain('action="/medicines/all"')
  })
})
