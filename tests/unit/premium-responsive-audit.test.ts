import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Premium audit v5 (2026-12-13): responsive / no-overlap guards.
// These pin the global rules so a future CSS edit cannot silently
// reintroduce sideways scroll, footer-under-nav, or overlay overflow.
const root = join(__dirname, '..', '..')
const css = readFileSync(join(root, 'src/app/globals.css'), 'utf8')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('premium responsive audit layer', () => {
  it('never scrolls sideways', () => {
    expect(css).toContain('html, body { overflow-x: clip; }')
  })

  it('fixed bottom chrome clears content incl. safe-area', () => {
    expect(css).toContain('padding-bottom: calc(6rem + env(safe-area-inset-bottom))')
    expect(css).toContain('.app-shell-root { padding-bottom: calc(4.5rem + env(safe-area-inset-bottom)); }')
    expect(read('src/components/app/app-shell.tsx')).toContain('app-shell-root')
  })

  it('overlays fit the viewport and scroll internally', () => {
    expect(css).toContain('[data-slot="dialog-content"]')
    expect(css).toContain('max-height: calc(100dvh - 2rem)')
    expect(css).toContain('max-width: calc(100vw - 1rem)')
  })

  it('chat and voice FABs live in opposite corners (no overlap)', () => {
    const chat = read('src/components/app/chat/chat-widget.tsx')
    const voice = read('src/components/app/common/voice-operator.tsx')
    expect(chat).toContain('bottom-20 left-4')
    expect(chat).not.toContain('bottom-20 right-4')
    expect(voice).toContain('right-4 z-40')
  })

  it('every work role gets a mobile nav (lab/ASHA/support included)', () => {
    const sidebar = read('src/components/app/layout/sidebar.tsx')
    expect(sidebar).toContain('items = labNav(t).slice(0, 5)')
    expect(sidebar).toContain("session.role === 'ASHA_WORKER'")
    expect(sidebar).toContain("session.role === 'SUPPORT_AGENT'")
    expect(sidebar).toContain('if (items.length === 0) return null')
    expect(sidebar).toContain('pb-[env(safe-area-inset-bottom)]')
  })

  it('floating language bar does not overlap login/register header toggles', () => {
    const picker = read('src/components/app/layout/language-picker.tsx')
    expect(picker).toContain("pathname === '/login' || pathname === '/register'")
  })

  it('topbar wraps instead of overflowing small phones', () => {
    expect(read('src/components/app/layout/topbar.tsx')).toContain('flex-wrap')
  })
})
