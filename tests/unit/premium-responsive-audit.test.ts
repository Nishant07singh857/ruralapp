import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Premium audit v5 (2026-12-13): responsive / no-overlap guards.
// These pin the global rules so a future CSS edit cannot silently
// reintroduce sideways scroll, footer-under-nav, or overlay overflow.
const root = join(__dirname, '..', '..')
const css = readFileSync(join(root, 'src/app/globals-base.css'), 'utf8')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('premium responsive audit layer', () => {
  it('never scrolls sideways', () => {
    expect(css).toContain('html, body { overflow-x: clip; }')
  })

  it('fixed bottom chrome clears content incl. safe-area', () => {
    // Public website/auth have no bottom widget, so no blank body strip;
    // signed-in footer is inside main's scroll area and main pb clears nav.
    expect(css).toContain('body { padding-bottom: 0; }')
    expect(css).not.toContain('padding-bottom: calc(6rem + env(safe-area-inset-bottom))')
    const shell = read('src/components/app/app-shell.tsx')
    expect(shell).toContain('pb-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+4.5rem)]')
    expect(shell.indexOf('<Footer />')).toBeLessThan(shell.indexOf('</main>'))
  })

  it('overlays fit the viewport and scroll internally', () => {
    expect(css).toContain('[data-slot="dialog-content"]')
    expect(css).toContain('max-height: 92dvh')
    expect(css).toContain('max-width: calc(100vw - 1rem)')
  })

  it('chat and voice FABs live in opposite corners (no overlap)', () => {
    const chat = read('src/components/app/chat/chat-widget.tsx')
    const voice = read('src/components/app/common/voice-operator.tsx')
    expect(chat).toContain('bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] left-[max(1rem,env(safe-area-inset-left))]')
    expect(chat).not.toContain('right-4')
    expect(voice).toContain('right-4 z-40')
    // Open chat spans the phone width: mic hides until it closes.
    expect(voice).toContain('isChatOpen || isAuthScreenEarly) return null')
  })

  it('every work role gets a mobile nav (lab/ASHA/support included)', () => {
    const sidebar = read('src/components/app/layout/sidebar.tsx')
    expect(sidebar).toContain("role === 'LAB_OPERATOR') return [{ items: labNav(t) }]")
    // Pharmacy pattern all panels: 4 main tabs, NO More; every
    // feature in the top hamburger drawer.
    expect(sidebar).toContain('NO More')
    expect(sidebar).toContain("ASHA_WORKER: ['asha-home', 'asha-village', 'asha-referrals', 'asha-followup']")
    expect(sidebar).toContain("key: 'ph-assisted', label: t('asha.nav.assisted')")
    expect(sidebar).toContain("SUPPORT_AGENT: ['admin-support'")
    expect(sidebar).toContain("role === 'ASHA_WORKER') return ashaGroups(t)")
    expect(sidebar).toContain('if (tabs.length === 0) return null')
    expect(sidebar).toContain('pb-[env(safe-area-inset-bottom)]')
  })

  it('delivery anchor tab (Earnings) never renders as a second Home tab', () => {
    // Re-audit 2026-12-21: deliveryNav ke dono item key 'del-dashboard'
    // hain (dashboard + earnings anchor); mobile nav dono ko Home
    // icon/label + active pill de raha tha. Anchor tab apna icon/label
    // rakhe aur active pill na le.
    const sidebar = read('src/components/app/layout/sidebar.tsx')
    expect(sidebar).toContain("anchor: 'delivery-earnings'")
    expect(sidebar).toContain("flat.find((i) => i.key === k && !i.anchor)")
    expect(sidebar).toContain('const active = tabActive(item.key)')
    expect(sidebar).toContain('{shortTabLabel(item)}')
  })

  it('public pages apply the store theme (.dark) like the app shell', () => {
    // Re-audit 2026-12-21: public home/medicines par night toggle icon
    // badalta tha par page light rehta tha — .dark class sirf app-shell
    // lagata tha, public pages use mount nahi karte.
    // P1 (audit A-02): ThemeProvider is now the single theme owner —
    // explicit choice, else OS prefers-color-scheme, applied pre-paint
    // by its inline script on every surface incl. public; the public
    // header toggle only flips the store theme.
    const provider = read('src/components/app/theme-provider.tsx')
    expect(provider).toContain('prefers-color-scheme: dark')
    expect(provider).toContain('PRE_PAINT_SCRIPT')
    expect(provider).toContain("classList.toggle('dark'")
    const chrome = read('src/app/(public)/public-chrome.tsx')
    expect(chrome).toContain('toggleTheme')
    expect(chrome).toContain('aria-pressed={theme === \'dark\'}')
  })

  it('viewportFit cover + dvh + toast above bottom nav', () => {
    const layout = read('src/app/layout.tsx')
    expect(layout).toContain('viewportFit: "cover"')
    expect(read('src/components/app/toaster-lazy.tsx')).toContain('mobileOffset')
    expect(css).toContain('[data-sonner-toaster]')
    expect(read('src/components/app/chat/chat-widget.tsx')).toContain('70dvh')
    expect(read('src/components/app/app-shell.tsx')).not.toContain('min-h-screen')
  })

  it('public homepage phone nav: bottom nav + drawer (owner 2026-12-29), patient app nav stays', () => {
    const chrome = read('src/app/(public)/public-chrome.tsx')
    const shell = read('src/app/(public)/_components.tsx')
    const home = read('src/app/(public)/home-sections-view.tsx')
    expect(chrome).not.toContain('bottom-nav')
    expect(chrome).not.toContain('mic-fab')
    expect(chrome).toContain('pb-[calc(5.5rem+env(safe-area-inset-bottom))]') // senior audit: watermark clear of bottom nav
    expect(shell).not.toContain('VoiceOperator')
    // Phone categories are a 2x2 grid since re-audit round 2 (the
    // rail cut cards mid-text); fix round 4 replaced the header
    // rail (active label clipped mid-word) with a non-sticky
    // five-column icon+label grid under a compact sticky top row.
    expect(home).toContain('grid grid-cols-2 gap-2.5 sm:hidden')
    expect(chrome).toContain('grid-cols-4') // phone bottom nav: 4 mains, icon+name, selected filled green
    expect(chrome).toContain('grid-cols-7') // lg..xl strip unchanged (laptop untouched)
    expect(chrome).not.toContain('sw-phone-rail')
    expect(home).toContain("t('pub2.hero.mobileSub')")
    // Login ke baad patient panel app hai: uska bottom nav preserve.
    expect(read('src/components/app/layout/sidebar.tsx')).toContain('inset-x-0 bottom-0')
    expect(read('src/components/app/app-shell.tsx')).toContain('<MobileNav />')
  })

  it('no floating language bar anywhere (owner rule 2026-12-16: Profile/Settings only)', () => {
    const picker = read('src/components/app/layout/language-picker.tsx')
    expect(picker).not.toContain('AuthLanguageBar')
    expect(read('src/components/app/app-shell.tsx')).not.toContain('LanguageChooser')
  })

  it('topbar wraps instead of overflowing small phones', () => {
    expect(read('src/components/app/layout/topbar.tsx')).toContain('flex-wrap')
  })

  it('slice C: form first on auth, cards/hints/scrollable tabs, 48px eye, no double verify header', () => {
    const login = read('src/components/app/login.tsx')
    expect(login.indexOf('order-1')).toBeLessThan(login.indexOf('order-2'))
    const register = read('src/components/app/register-request.tsx')
    expect(register.indexOf('order-1')).toBeLessThan(register.indexOf('order-2'))
    const catalogue = read('src/app/(public)/catalogue-sections.tsx')
    expect(catalogue).toContain('sm:hidden')
    expect(catalogue).toContain('hidden overflow-x-auto')
    expect(read('src/components/ui/table.tsx')).toContain('common.tableScrollHint')
    expect(read('src/components/ui/tabs.tsx')).toContain('overflow-x-auto')
    expect(read('src/components/ui/dialog.tsx')).toContain('max-h-[92dvh]')
    expect(read('src/components/ui/alert-dialog.tsx')).toContain('max-h-[92dvh]')
    expect(read('src/components/app/auth/reset-password.tsx')).toContain('size-12')
    expect(read('src/components/app/admin/views.tsx')).toContain('<AdminVerifyQueue embedded />')
    expect(read('src/components/app/pharmacy-register.tsx')).toContain('/partner-apply?role=PHARMACY')
    expect(css).toContain('font-size: max(16px, 1rem)')
  })
})
