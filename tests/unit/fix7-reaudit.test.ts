import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dict as hi } from '@/lib/i18n/hi'
import { dict as en } from '@/lib/i18n/en'

// Fix round 7 (re-audit 6, 8.6/10): html lang under Hindi UI, patient
// register steps, template skeleton, partner verify once, auth rail
// fill, legal width, voice mic/shell, gold eyebrow AA, 404 parity.
// Listing settling: code bound already shipped in fix 6 — prod
// re-measure only, no code change here.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('fix round 7', () => {
  it('html lang comes from the cookie server-side and client-side', () => {
    const layout = read('src/app/layout.tsx')
    expect(layout).toContain('await cookies()')
    expect(layout).toContain('lang={bcp47ForLang(lang)}')
    expect(layout).not.toContain('<html lang="en"')
    // Pre-paint script follows a cookie-only choice too.
    expect(layout).toContain('swasth-lang=([^;]*)')
    // Client sync adopts the cookie choice into the store.
    const sync = read('src/components/app/common/html-lang-sync.tsx')
    expect(sync).toContain('LANG_COOKIE')
    expect(sync).toContain('isEnabledLang(cookieLang)')
    expect(sync).toContain('document.documentElement.lang = bcp47ForLang(lang)')
  })

  it('patient register rail shows patient steps, not partner steps', () => {
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    expect(chrome).toContain("t('patreg.steps')")
    expect(chrome).not.toContain("t('reg.steps')")
    expect(en['patreg.steps']).toContain('Create your account')
    expect(en['patreg.steps']).not.toMatch(/verify|admin/i)
    expect(hi['patreg.steps']).not.toContain('एडमिन')
  })

  it('template skeleton varies: FAQ/services headings, CTA count, order', () => {
    const view = read('src/app/(public)/page-sections-view.tsx')
    for (const k of ['pub7.faq.med', 'pub7.faq.pharm', 'pub7.faq.doc', 'pub7.faq.lab', 'pub7.feat.med', 'pub7.feat.lab']) {
      expect(view, k).toContain(k)
      expect(en[k], k).toBeTruthy()
      expect(hi[k], k).toBeTruthy()
      expect(en[k]).not.toBe('Common questions')
    }
    // CTA count varies: medicines/labs/help keep two, pharmacies and
    // doctors carry one hero CTA.
    expect(view).toContain("secondary={{ href: '/app/requests/new'")
    expect(view).not.toContain("secondary={{ href: '/app/pharmacies'")
    expect(view).not.toContain("secondary={{ href: '/labs', label: t('pub.doc.cta2')")
    // Section order: labs directory before steps; medicines cross-link
    // before FAQ.
    expect(view.indexOf('kind="labs"')).toBeLessThan(view.indexOf("heading={t('pub7.feat.lab')}"))
    expect(view.indexOf('pub.med.cross')).toBeLessThan(view.indexOf('pub7.faq.med'))
  })

  it('partner verify claim is stated once (the steps line)', () => {
    expect(en['reg.steps']).toContain('We verify')
    expect(en['reg.sub']).not.toMatch(/verify|admin approval/i)
    expect(en['auth6.rail.partner.title']).not.toMatch(/checked|verify/i)
    expect(hi['reg.sub']).not.toContain('जाँचेंगे')
    expect(hi['auth6.rail.partner.title']).not.toContain('जाँची')
  })

  it('auth rail stretches to the card and partner rail fills', () => {
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    expect(chrome).toContain('lg:self-stretch')
    expect(chrome).toContain("variant === 'partner' ? 'lg:sticky lg:top-24 lg:self-start'") // round 8: partner-only sticky, tall form
    expect(chrome).toContain('lg:items-stretch')
    expect(chrome).toContain("'reg.role.pharmacy'")
    expect(chrome).toContain('mt-auto border-t border-sw-hairline')
  })

  it('legal desktop is document + rail, not a narrow lone column', () => {
    const legal = read('src/app/(public)/legal/[page]/legal-route-client.tsx')
    expect(legal).toContain('max-w-6xl')
    expect(legal).toContain('lg:grid-cols-[minmax(0,1fr)_20rem]')
    expect(legal).toContain('lg:sticky lg:top-24')
    expect(legal).not.toContain('max-w-3xl px-5')
  })

  it('voice mic is smaller and the typed shell is 12px', () => {
    for (const f of [
      'src/components/app/patient/voice-first-entry.tsx',
      'src/components/app/patient/voice-hero.tsx',
    ]) {
      const src = read(f)
      expect(src, f).toContain('size-32')
      expect(src, f).not.toContain('size-44')
      expect(src, f).toContain('rounded-[0.75rem] border border-input bg-sw-card p-1.5')
      expect(src, f).not.toContain('rounded-2xl border border-input')
    }
    expect(read('src/components/app/common/voice-nav-panel.tsx')).toContain('rounded-[0.75rem] border border-input')
  })

  it('gold eyebrow token passes AA on light fields', () => {
    const css = read('src/app/globals-base.css')
    expect(css).toContain('--sw-olive: #7a560f')
    // #7a560f: 6.20:1 ivory, 5.61:1 mint (worst light field) — both
    // above the 4.5:1 small-text AA floor; design-contrast.test.ts
    // computes the pairs from the token.
  })

  it('404 header has language dropdown, voice, large-text, theme', () => {
    const controls = read('src/app/not-found-controls.tsx')
    expect(controls).toContain('ENABLED_LANGUAGES.map')
    expect(controls).toContain('<select')
    expect(controls).toContain('swasth-voice-operation')
    expect(controls).toContain('swasth-large-text')
    expect(controls).toContain('swasth-theme')
    const nf = read('src/app/not-found.tsx')
    expect(nf).toContain('.nf-tools{order:4;flex-basis:100%')
    expect(nf).toContain('.large-text .nf-main h1')
  })
})
