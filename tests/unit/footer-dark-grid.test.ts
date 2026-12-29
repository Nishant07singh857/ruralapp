import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Owner 2026-12-29: footer.design Dark + Grid apply — sirf footer,
// home redesign baad mein. Ye pins usi footer ko bandhte hain.
const chrome = readFileSync(join(process.cwd(), 'src/app/(public)/public-chrome.tsx'), 'utf8')
const footer = chrome.slice(chrome.indexOf('export function PublicFooter'))

describe('footer dark grid (owner pick)', () => {
  it('dark emerald grid: column dividers desktop + mobile 2-col grid', () => {
    expect(footer).toContain('lg:border-s lg:border-white/10')
    expect(footer).toContain('grid grid-cols-2 border-y border-white/10 md:hidden')
    expect(footer).toContain('uppercase tracking-[0.14em] text-sw-lime')
  })
  it('language menu + giant quiet watermark in footer', () => {
    expect(footer).toContain('<LanguageMenu align="start"')
    expect(footer).toContain('text-[clamp(4.5rem,14vw,11rem)]')
    expect(footer).toContain('text-white/[0.07]')
  })
  it('112 + legal accordion stay', () => {
    expect(footer).toContain('href="tel:112"')
    expect(footer).toContain('<details className="group md:hidden">')
  })
})
