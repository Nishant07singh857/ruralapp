import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dict as hi } from '@/lib/i18n/hi'
import { dict as en } from '@/lib/i18n/en'

// Fix round 5 (re-audit 4, 8.0/10): mobile nav proportions, listing
// skeleton, page-skeleton variation, voice copy, radius discipline,
// Hindi panel script. Pins keep each fix from silently regressing.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('fix round 5', () => {
  it('mobile nav active state is an icon pill, toolbar is labelled', () => {
    const chrome = read('src/app/(public)/public-chrome.tsx')
    expect(chrome).toContain('h-7 w-11 items-center justify-center rounded-full')
    expect(chrome).not.toContain('min-h-[3.75rem]')
    expect(chrome).toContain("t('a11y.largeTextShort')") // voice is the top-row mic; strip cells are labelled
    expect(chrome).toContain("t('theme.label')")
    // Footer legal links read across rows under one heading that
    // spans both columns (round 8; was flow-col with an apparently
    // unlabelled second column).
    expect(chrome).toContain('grid grid-cols-2 gap-x-8')
    expect(chrome).not.toContain('grid-flow-col')
  })

  it('listing placeholder and loading state share one shell', () => {
    const lazy = read('src/app/(public)/directory-lazy.tsx')
    const dir = read('src/app/(public)/public-directory.tsx')
    expect(lazy).toContain('DirectoryShell')
    expect(lazy).toContain('DirectorySkeletonRows')
    expect(dir).toContain('DirectoryShell')
    expect(dir).toContain('DirectorySkeletonRows')
    expect(lazy).not.toContain('sw-skeleton mt-6 min-h-14')
  })

  it('public pages vary hero, order and FAQ selection', () => {
    const view = read('src/app/(public)/page-sections-view.tsx')
    // Dark checklist panel survives on pharmacies + labs only.
    expect(view.match(/aside=\{\{/g)).toHaveLength(1)
    expect(view.match(/chips=\{\[/g)).toHaveLength(1)
    expect(view).toContain('indices={[1, 2, 4, 5]}')
    expect(view).toContain('indices={[1, 2, 3]}')
    expect(view).toContain('indices={[1, 2, 3, 5]}')
    // Emergency card: phone icon + tap-to-call, never a check.
    expect(view).toContain('href="tel:112"')
    expect(view).toContain('PhoneCall')
    // FAQ desktop fills the width with a heading rail.
    expect(view).toContain('lg:col-span-8')
    // Home categories panel is desktop-only (no mobile duplicate).
    const home = read('src/app/(public)/home-sections-view.tsx')
    expect(home).toContain('relative hidden overflow-hidden rounded-sheet')
  })

  it('voice copy never implies ordering', () => {
    expect(en['pub.med.f4t']).toBe('Search by speaking')
    expect(en['pub.med.faq5.q']).toBe('Can I search by speaking?')
    expect(en['pub.med.faq5.a']).toContain('never places an order')
    expect(hi['pub.med.f4t']).toBe('बोलकर खोजें')
    expect(hi['pub.med.faq5.a']).toContain('कभी ऑर्डर नहीं करती')
    for (const dict of [en, hi]) {
      const bad = Object.entries(dict)
        .filter(([k]) => !k.startsWith('legal.'))
        .filter(([, v]) => /order by speaking|voice order|वॉइस ऑर्डर|आवाज़ ऑर्डर/i.test(v))
        .map(([k]) => k)
      expect(bad).toEqual([])
    }
  })

  it('inputs/search are rounded-rect, partner role icons uniform', () => {
    expect(read('src/components/ui/input.tsx')).toContain('rounded-[0.75rem] border border-input') // 12px guide radius
    const home = read('src/app/(public)/home-sections-view.tsx')
    expect(home).toContain('sm:rounded-[0.75rem]') // laptop search rounded-rect; phone pill in emerald hero (owner 2026-12-29)
    const reg = read('src/components/app/register-request.tsx')
    expect(reg.match(/hue: 'bg-sw-mint text-sw-forest'/g)).toHaveLength(5)
    expect(reg).not.toContain("hue: 'bg-white")
  })

  it('auth rail does not repeat the card subtitle', () => {
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    expect(chrome).toContain("title: t('auth6.rail.register.title')")
    expect(chrome).toContain("title: t('auth6.rail.forgot.title')")
    expect(chrome).toContain("title: t('auth6.rail.reset.title')")
    expect(chrome).toContain("title: t('auth6.rail.partner.title')")
    expect(chrome).not.toContain("title: t('auth.forgot.subtitle')")
    expect(chrome).not.toContain("badge: t('patreg.sub')")
  })

  it('Hindi login spelling is consistent', () => {
    expect(hi['pub.nav.login']).toBe('लॉगिन')
    const bad = Object.entries(hi)
      .filter(([k]) => !k.startsWith('legal.'))
      .filter(([, v]) => v.includes('लॉग इन'))
      .map(([k]) => k)
    expect(bad).toEqual([])
  })

  it('Hindi panel loanwords are Devanagari (legal excluded)', () => {
    const latin = /\b(pharmacy|pharmacies|prescription|password|payment|patient|doctor|delivery|schedule|cart|admin|login|checkout|refund|quantity|optional|clinic|online|email|mobile|pincode|voice|refill|photo|brand|partner|catalogue|request|licence|consent|registration|pending|specialty)\b/i
    const offenders = Object.entries(hi)
      .filter(([k]) => !k.startsWith('legal.'))
      // Example values a user types / sees as a sample name stay Latin.
      .filter(([k]) => !['phreg.ph.name', 'reg.specialty', 'auth.ph.specialty', 'csvImport.dropzoneHint', 'pay.notConfigured', 'pub.foot.refund'].includes(k))
      .filter(([, v]) => latin.test(v.replace(/\{[^}]*\}/g, '')))
      .map(([k]) => k)
    expect(offenders).toEqual([])
  })

  it('en/hi key parity for new keys', () => {
    for (const k of ['pubv2.voiceLabel', 'theme.label', 'auth6.rail.register.title', 'auth6.rail.forgot.title', 'auth6.rail.reset.title', 'auth6.rail.partner.title']) {
      expect(en[k], k).toBeTruthy()
      expect(hi[k], k).toBeTruthy()
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(hi).sort())
  })

  it('404 header aligns with site header, theme icon is SVG', () => {
    expect(read('src/app/not-found.tsx')).toContain('maxWidth: 1280')
    const controls = read('src/app/not-found-controls.tsx')
    expect(controls).toContain('<svg')
    expect(controls).not.toContain('☾')
    expect(controls).not.toContain('☀')
  })

  it('legal TOC rows are compact and numbered', () => {
    const legal = read('src/components/app/common/legal.tsx')
    expect(legal).toContain('sm:grid-cols-2')
    expect(legal).toContain('min-h-12 items-center gap-2.5')
  })
})
