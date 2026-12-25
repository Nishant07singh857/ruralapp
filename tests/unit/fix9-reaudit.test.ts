import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const read = (p: string) => readFileSync(p, 'utf8')

describe('fix round 9 (re-audit 8 lows)', () => {
  it('accessibility copy: beta fallback is Hindi, voice is navigation-only', () => {
    for (const f of ['src/lib/i18n/en.ts', 'src/lib/i18n/hi.ts']) {
      const s = read(f)
      expect(s).not.toContain('show in English')
      expect(s).not.toContain('English में दिख')
      expect(s).not.toMatch(/voice ordering|वॉइस ऑर्डरिंग|वॉइस ऑर्डर,/)
      expect(s).not.toMatch(/legal\.accessibility\.s3\.b2.*roadmap/)
      expect(s).not.toMatch(/legal\.accessibility\.s3\.b2.*रोडमैप/)
    }
    expect(read('src/lib/i18n/en.ts')).toContain('orders and payments are never placed by voice')
  })
  it('beta auth header height parity with public header', () => {
    const auth = read('src/components/app/auth/auth-chrome.tsx')
    expect(auth).toContain('px-4 py-1 sm:px-6 sm:py-2.5')
    expect(auth).toContain('[&>button]:min-h-11 sm:[&>button]:min-h-12')
    expect(read('src/components/app/common/beta-notice.tsx')).toContain('min-h-9')
    expect(read('src/components/app/common/beta-notice.tsx')).not.toContain('leading-[1.9]')
  })
  it('footer + 404 short links have min tap width/padding', () => {
    expect(read('src/app/(public)/public-chrome.tsx')).toContain('min-w-11')
    const nf = read('src/app/not-found.tsx')
    expect(nf).toContain('minWidth: 48')
    expect(nf).toContain("padding: '0 10px'")
  })
  it('Google coming-soon dead box removed, minimal honest note', () => {
    const g = read('src/components/app/auth/google-option.tsx')
    expect(g).not.toContain('min-h-[5.25rem]')
    expect(g).toContain('role="note"')
  })
  it('primary pill kept, secondary buttons 12px rounded-rect', () => {
    const b = read('src/components/ui/button.tsx')
    expect(b).toContain('default: "rounded-full')
    expect(b).toContain('gap-2 rounded-[0.75rem] text-sm')
    expect(read('src/app/not-found.tsx')).toContain('borderRadius: 14')
  })
})
