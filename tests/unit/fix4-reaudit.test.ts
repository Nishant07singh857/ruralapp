import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dict as hi } from '@/lib/i18n/hi'
import { dict as en } from '@/lib/i18n/en'

// Fix round 4 (re-audit 3, 7.6/10): mobile nav grid, slow settling,
// template repetition, Hindi script consistency + lows. These pins
// keep each fix from silently regressing.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('fix round 4', () => {
  it('mobile nav is a full-label grid, only the top row sticks', () => {
    const chrome = read('src/app/(public)/public-chrome.tsx')
    expect(chrome).toContain('grid-cols-7') // 5 destinations + text-size + theme, one strip (senior-tester fix)
    expect(chrome).not.toContain('overflow-x-auto')
    // Language selector stays in the sticky top row on phones.
    expect(chrome).toContain('xl:hidden [&>button]:min-h-11')
  })

  it('Hindi choice server-renders via cookie, English stays default', () => {
    expect(read('src/lib/i18n/server-lang.ts')).toContain("raw === 'hi'")
    expect(read('src/components/app/layout/language-picker.tsx')).toContain('writeLangCookie(code)')
    expect(read('src/app/(public)/layout.tsx')).toContain('InitialLangProvider')
    expect(read('src/app/login/page.tsx')).toContain('initialLangFromCookie')
    // No cookie / unknown value = English, never browser language.
    expect(read('src/lib/i18n/server-lang.ts')).toContain("return { lang: 'en' }")
  })

  it('Google + partner role resolve in the initial payload', () => {
    expect(read('src/app/login/page.tsx')).toContain('googleConfig()')
    expect(read('src/components/app/auth/google-option.tsx')).toContain('initialClientId')
    expect(read('src/components/app/auth/google-option.tsx')).toContain('}, 1500)')
    expect(read('src/app/partner-apply/page.tsx')).toContain('partnerRole')
    expect(read('src/components/app/register-request.tsx')).toContain('initialRole')
  })

  it('listing skeleton settles itself within the bound', () => {
    const dir = read('src/app/(public)/public-directory.tsx')
    expect(dir).toContain('setFailed(true)')
    expect(dir).toContain('}, 10000)') // rural slow-network bound, font/report round
  })

  it('labs page is lab-specific, doctors hero has an aside', () => {
    const view = read('src/app/(public)/page-sections-view.tsx')
    expect(view).toContain("prefix=\"pub.lab\"")
    expect(view).toContain("t('pub.doc.em.t')")
    expect(view).not.toContain("t('pub.doc.f3t'), text: t('pub.doc.f3d')")
    expect(en['pub.lab.faq1.q']).toBeTruthy()
    expect(hi['pub.lab.faq1.q']).toBeTruthy()
  })

  it('auth rail varies per screen, partner steps not duplicated', () => {
    const chrome = read('src/components/app/auth/auth-chrome.tsx')
    for (const v of ['login', 'register', 'forgot', 'reset', 'partner']) {
      expect(chrome).toContain(`${v}: {`)
    }
    expect(read('src/components/app/register-request.tsx')).toContain('variant="partner"')
    expect(read('src/components/app/register-request.tsx')).not.toContain('<AuthSidePanel title=')
  })

  it('no italic in the home hero (sans system)', () => {
    const home = read('src/app/(public)/home-sections-view.tsx')
    expect(home).not.toContain('italic')
    expect(home).not.toContain('accent={')
  })

  it('Hindi public/auth copy uses Devanagari loanwords consistently', () => {
    const prefixes = ['pub.', 'pub2.', 'pub6.', 'auth.', 'reg.', 'login.', 'patreg.']
    const latin = /\b(catalogue|pharmacy|pharmacies|prescription|request|requests|pickup|partner)\b/i
    const offenders = Object.entries(hi)
      .filter(([k]) => prefixes.some((p) => k.startsWith(p)))
      .filter(([, v]) => latin.test(v))
      .map(([k]) => k)
    expect(offenders).toEqual([])
  })

  it('404 has language/theme controls; medicines/all sentence completes', () => {
    expect(read('src/app/not-found.tsx')).toContain('NotFoundControls')
    expect(en['pub.cat.sub']).toMatch(/\.$/)
    expect(hi['pub.cat.sub']).toMatch(/।$/)
  })
})
