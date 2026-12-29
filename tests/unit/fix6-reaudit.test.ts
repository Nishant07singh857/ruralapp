import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dict as hi } from '@/lib/i18n/hi'
import { dict as en } from '@/lib/i18n/en'

// Fix round 6 (re-audit 5, 8.3/10): computed field radius, 404
// header, template skeleton, voice/trust copy, Hindi first frame,
// catalogue dedupe, footer, dark hierarchy, listing settling.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('fix round 6', () => {
  it('field radius is decided by the global rule at 12px, not 999px', () => {
    const css = read('src/app/globals-base.css')
    // The unlayered element rule beats layered rounded-* utilities;
    // it must carry the rounded-rect value itself.
    expect(css).toContain('select, textarea, [data-slot="select-trigger"] { border-radius: 0.75rem; }')
    expect(css).not.toMatch(/input:not\([^)]*\)[^}]*border-radius: 999px/)
    for (const f of [
      'src/components/ui/input.tsx',
      'src/components/ui/select.tsx',
      'src/components/ui/textarea.tsx',
      'src/components/app/auth/auth-chrome.tsx',
      'src/components/app/register-request.tsx',
      'src/app/(public)/home-sections-view.tsx',
      'src/app/(public)/catalogue-sections.tsx',
      'src/app/(public)/public-directory.tsx',
      'src/app/(public)/directory-shell.tsx',
    ]) {
      expect(read(f), f).toContain('rounded-[0.75rem]')
      expect(read(f), f).not.toContain('rounded-2xl border border-input')
    }
  })

  it('404 header controls at site parity (supersedes compact row, fix 7)', () => {
    const nf = read('src/app/not-found.tsx')
    expect(nf).toContain('.nf-tools{order:4;flex-basis:100%')
    const controls = read('src/app/not-found-controls.tsx')
    expect(controls).toContain('ENABLED_LANGUAGES')
    expect(controls).toContain("flexWrap: 'nowrap'")
  })

  it('home services merge into the hero grid on phones', () => {
    const home = read('src/app/(public)/home-sections-view.tsx')
    expect(home).toContain('hidden pb-12 sm:block sm:pb-16')
    // Care-plan destination survives the merge as a phone-only row.
    expect(home).toContain("t('pub2.svc.plan.t')")
    expect(home).toContain('sm:hidden')
  })

  it('trust claims stay at two on home and partner', () => {
    expect(en['pub2.hero.eyebrow']).toBe('Catalogue + pharmacy requests')
    expect(hi['pub2.hero.eyebrow']).toBe('कैटलॉग + फ़ार्मेसी अनुरोध')
    expect(en['pub2.testi.placeholder2']).not.toMatch(/verified|pharmacist-checked/i)
    expect(hi['pub2.testi.placeholder2']).not.toContain('फार्मासिस्ट-checked')
    const reg = read('src/components/app/register-request.tsx')
    expect(reg).not.toContain("t('reg.verifyTile')")
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    expect(chrome).toContain("sub: t('pub2.partner.d')")
  })

  it('strip heroes fill the right half; FAQ/features vary per page', () => {
    const view = read('src/app/(public)/page-sections-view.tsx')
    expect(view).toContain("t('pub.cat.searchScope')")
    expect(view).toContain('href="/medicines/all"')
    // Doctors cross-link moved into the emergency aside.
    expect(view.match(/pub\.doc\.cross/g)).toHaveLength(2)
    expect(view).toContain('layout="stack"')
    expect(view).toContain('layout="wide"')
    expect(view).toContain('eyebrow=""')
  })

  it('auth rail fills its lower half with note + help', () => {
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    expect(chrome).toContain('lg:min-h-[32rem]')
    expect(chrome).toContain('mt-auto border-t border-sw-hairline')
    expect(chrome).toContain("t('pub6.help.still')")
    expect(chrome).toContain("t('reg.licenceDocumentHint')")
    // Register rail lists next steps, not bare service names.
    expect(chrome).not.toContain("points: [t('pub2.svc.med.t')")
  })

  it('voice copy never implies voice does the rest', () => {
    for (const dict of [en, hi]) {
      const bad = Object.entries(dict)
        .filter(([k]) => !k.startsWith('legal.'))
        .filter(([, v]) => /I will do the rest|बाकी मैं कर दूँगा/.test(v))
        .map(([k]) => k)
      expect(bad).toEqual([])
    }
    expect(en['voice.entry.sub']).toContain('you check and confirm')
    expect(hi['voice.hero.onboarding3']).toContain('पुष्टि आप ही करेंगे')
  })

  it('Hindi first frame includes the theme label', () => {
    expect(read('src/lib/i18n/server-lang.ts')).toContain("'theme.',")
    expect(hi['theme.label']).toBe('थीम')
  })

  it('catalogue container aligns and disclaimer states once', () => {
    const cat = read('src/app/(public)/catalogue-sections.tsx')
    expect(cat).not.toContain('max-w-5xl')
    expect(cat.match(/<Disclaimer text=/g)).toHaveLength(2) // once on /all (round 8 combined block), once on detail
  })

  it('placeholder room and asterisk cannot orphan', () => {
    const reg = read('src/components/app/register-request.tsx')
    expect(reg).toContain('min-w-0 rounded-[0.75rem] border border-input bg-white px-4')
    expect(reg).toContain("{'\\u00a0'}*")
  })

  it('mobile footer collapses legal, desktop keeps columns', () => {
    const chrome = read('src/app/(public)/public-chrome.tsx')
    expect(chrome).toContain('grid grid-cols-2 md:hidden') // footer dark-grid: mobile 2-col
    expect(chrome).toContain('<details className="group md:hidden">')
    expect(chrome).toContain("'hidden md:block lg:ps-8'") // owner 2026-12-29: footer lines removed
    expect(chrome).toContain('grid grid-cols-2 gap-x-8') // round 8: heading spans both legal columns
  })

  it('dark surfaces step apart with elevation', () => {
    const css = read('src/app/globals-base.css')
    expect(css).toContain('.dark .bg-sw-card { background-color: #24382f;') // round 8 widened step
    expect(css).toContain('.dark .bg-sw-mint { background-color: #175040;')
    expect(css).toContain('.dark .border-sw-hairline { border-color: #3a6b58; }')
    expect(css).toContain('inset 0 1px 0 rgb(255 255 255 / 0.10)')
  })

  it('listing settles inside 10s (rural network) with a visible loading label', () => {
    expect(read('src/app/(public)/public-directory.tsx')).toContain('}, 10000)')
    const lazy = read('src/app/(public)/directory-lazy.tsx')
    expect(lazy).toContain('rootMargin="1200px"')
    expect(lazy).toContain('fallbackMs={300}')
    expect(read('src/app/(public)/directory-shell.tsx')).toContain('{label}</p>')
    expect(read('src/app/(public)/medicines/all/page.tsx')).toContain('3000)')
  })
})
