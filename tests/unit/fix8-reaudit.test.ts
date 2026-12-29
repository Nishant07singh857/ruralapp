import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dict as hi } from '@/lib/i18n/hi'
import { dict as en } from '@/lib/i18n/en'
import { isBetaLang, renderedLangForChoice } from '@/lib/i18n/registry'

// Fix round 8 (re-audit 7, 8.7/10): 404 dark shell + full Hindi +
// labelled phone toolbar, beta-language SSR honesty, auth rail
// overshoot/empty partner rail, medicines/all single disclaimer,
// home-mobile service duplication, dark card hierarchy, shorter
// mobile footer.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('fix round 8', () => {
  it('404 dark themes header, footer, wordmark and controls', () => {
    const nf = read('src/app/not-found.tsx')
    for (const rule of [
      '.nf-header{background:#071f1b!important',
      '.nf-foot{background:#071f1b!important}',
      '.nf-wordmark{color:#faf7f0!important}',
      '.nf-dot{color:#e8c476!important}',
      '.nf-btn{background:rgba(255,255,255,0.08)!important',
      '.nf-lang-select{background-color:rgba(255,255,255,0.08)!important',
      '.nf-login{background:#e8c476!important;color:#10201b!important}',
      'html:not(.light)',
    ]) {
      expect(nf, rule).toContain(rule)
    }
    expect(nf).toContain('className="nf-shell"')
    const controls = read('src/app/not-found-controls.tsx')
    expect(controls).toContain('className="nf-btn nf-lang-select"')
    expect(controls.match(/className="nf-btn"/g)).toHaveLength(2)
    expect(controls).toContain('className="nf-btn nf-large"')
  })

  it('404 renders fully in Hindi with a Hindi cookie, beta included', () => {
    const nf = read('src/app/not-found.tsx')
    expect(nf).toContain("await cookies()")
    expect(nf).toContain("'यह पेज नहीं मिला'")
    expect(nf).toContain("['/medicines', 'दवाएँ']")
    expect(nf).toContain("hindi ? 'लॉगिन' : 'Login'")
    expect(nf).toContain("hindi ? 'दवा खोजें' : 'Search medicines'")
    expect(nf).toContain('बीटा — कुछ पाठ हिंदी में दिख सकता है')
    expect(nf).toContain('<NotFoundControls initialLang={choice} hindi={hindi} />')
  })

  it('404 phone toolbar is labelled like the site toolbar', () => {
    const nf = read('src/app/not-found.tsx')
    expect(nf).toContain('.nf-tool-label{display:inline!important')
    expect(nf).toContain('.nf-tools{order:4;flex-basis:100%')
    const controls = read('src/app/not-found-controls.tsx')
    for (const label of ["'आवाज़'", "'बड़ा अक्षर'", "'थीम'", "'Voice'", "'Large text'", "'Theme'"]) {
      expect(controls, label).toContain(label)
    }
    expect(controls.match(/className="nf-tool-label"/g)).toHaveLength(3)
  })

  it('beta languages: rendered lang is Hindi, never ur-IN/rtl over Hindi body', () => {
    expect(renderedLangForChoice('en')).toBe('en')
    expect(renderedLangForChoice('hi')).toBe('hi')
    for (const beta of ['ur', 'mr', 'bn', 'ta', 'te', 'kn', 'ml', 'gu', 'pa', 'or', 'as']) {
      expect(renderedLangForChoice(beta), beta).toBe('hi')
      expect(isBetaLang(beta), beta).toBe(true)
    }
    expect(isBetaLang('hi')).toBe(false)
    expect(isBetaLang('en')).toBe(false)
    const layout = read('src/app/layout.tsx')
    expect(layout).toContain('renderedLangForChoice(')
    expect(layout).not.toContain("ur:'ur-IN'")
    const sync = read('src/components/app/common/html-lang-sync.tsx')
    expect(sync).toContain('renderedLangForChoice(chosenLang)')
  })

  it('beta SSR renders the beta subset over Hindi, with a visible notice', () => {
    const serverLang = read('src/lib/i18n/server-lang.ts')
    expect(serverLang).toContain('getBetaSubset(raw)')
    expect(serverLang).toContain('{ ...getHindiSubset(), ...beta }')
    expect(serverLang).toContain('isLegalKey')
    const serverT = read('src/app/(public)/server-t.ts')
    expect(serverT).toContain("if (lang !== 'en' && dict) return { t: makeT(dict), lang }")
    const notice = read('src/components/app/common/beta-notice.tsx')
    expect(notice).toContain("t('lang.betaNote')")
    expect(notice).toContain('isBetaLang(lang)')
    expect(read('src/app/(public)/public-chrome.tsx')).toContain('<BetaNotice />')
    expect(read('src/components/app/auth/auth-chrome.tsx')).toContain('<BetaNotice />')
  })

  it('auth rail: steps grouped, partner rail sticky with role descriptions', () => {
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    expect(chrome).not.toContain('lg:justify-evenly')
    expect(chrome).toContain('lg:justify-center lg:gap-9')
    expect(chrome).toContain("variant === 'partner' ? 'lg:sticky lg:top-24 lg:self-start' : 'lg:self-stretch'")
    expect(chrome).toContain("'pub6.partner.med.d'")
    expect(en['pub6.partner.med.d']).toBeTruthy()
    expect(hi['pub6.partner.med.d']).toBeTruthy()
  })

  it('medicines/all states the disclaimer once', () => {
    expect(en['pub.cat.sub']).not.toMatch(/live stock/i)
    expect(hi['pub.cat.sub']).not.toContain('लाइव स्टॉक')
    const cat = read('src/app/(public)/catalogue-sections.tsx')
    expect(cat).toContain("`${t('pub2.hero.searchNote')} ${t('med.substitutes.disclaimer')}`")
    // The duplicate top search link hides when the error card repeats it.
    expect(cat).toContain('{loadFailed ? null : (')
  })

  it('home phones do not repeat services in nav + hero grid', () => {
    const chrome = read('src/app/(public)/public-chrome.tsx')
    expect(chrome).not.toContain("{pathname === '/' ? null : (") // header consistent on home too
    expect(chrome).toContain('grid-cols-7') // 5 destinations + text-size + theme, one strip (senior-tester fix)
  })

  it('dark cards keep a visible hierarchy', () => {
    const css = read('src/app/globals-base.css')
    expect(css).toContain('.dark .bg-sw-cream { background-color: #04120f; }')
    expect(css).toContain('.dark .bg-sw-sage { background-color: #0a2620; }')
    expect(css).toContain('.dark .bg-sw-card { background-color: #24382f;')
    expect(css).toContain('.dark .bg-sw-mint { background-color: #175040;')
    expect(css).toContain('.dark .bg-sw-forest { background-color: #1d6b5c; }')
  })

  it('mobile footer is shorter, legal heading spans both columns', () => {
    const chrome = read('src/app/(public)/public-chrome.tsx')
    expect(chrome).toContain('min-h-11 min-w-11 items-center rounded-[10px] px-2 text-[0.9375rem]') // fix9: short-link tap width
    expect(chrome).toContain('grid gap-6 sm:gap-8 md:grid-cols-2') // footer dark-grid spacing
    expect(chrome).toContain("'mt-2 grid grid-cols-2 gap-x-8'")
    expect(chrome).not.toContain('grid-flow-col')
  })
})
