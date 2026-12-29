import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
// Senior audit 2026-12-29 gate: /help crash was a function prop
// crossing server->client; header must stay opaque; address must
// not persist in localStorage on shared phones.
const read = (p: string) => readFileSync(p, 'utf8')
describe('senior audit fixes', () => {
  it('help search takes a string template, not a function', () => {
    const s = read('src/app/(public)/help-faq-search.tsx')
    expect(s).toContain('showingTemplate: string')
    expect(s).not.toContain('=> string')
  })
  it('public header is opaque', () => {
    expect(read('src/app/(public)/public-chrome.tsx')).not.toContain('bg-sw-cream/80')
  })
  it('delivery address is session-only', () => {
    expect(read('src/components/app/patient/checkout.tsx')).not.toContain("localStorage.setItem('swasth-delivery'")
  })
  it('privacy/terms short URLs redirect', () => {
    const c = read('next.config.ts')
    expect(c).toContain('"/privacy"'); expect(c).toContain('"/terms"')
  })
})
