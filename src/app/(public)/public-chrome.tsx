'use client'
// Public chrome — showcase §1 exact structure: frosted cream sticky
// bar, clean "Swasth." wordmark (24px), quiet centre links, Login
// arrow-chip pill. Language selector pill lives here too (audit P0:
// Hindi-first app must let a visitor choose Hindi before login) —
// in the main row on ≥md, pinned at the start of the phone nav rail
// below that so the header never overflows or cuts it off.
// Footer: deep-forest, 36px top radius, pill links (showcase footer).
// v6: active nav pill (was aria-only), scroll shadow, footer trust
// ledger. No bottom widget anywhere on public pages.
import * as React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowRight, Check, Moon, Sun } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { LargeTextToggle } from '@/components/design/large-text-toggle'
import { VoiceNavButton } from '@/components/app/common/voice-nav'
import { useRegisterServiceWorker } from '@/lib/offline/register-sw'

export function PublicHeader() {
  useRegisterServiceWorker()
  const t = useT()
  const pathname = usePathname()
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const [scrolled, setScrolled] = React.useState(false)
  const railRef = React.useRef<HTMLElement>(null)
  // Keep the active phone-nav pill in view (it was clipped at the
  // rail edge on /labs, /pharmacies, /help).
  React.useEffect(() => {
    railRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' })
  }, [pathname])
  // Night mode: ThemeProvider (root layout) owns the .dark class —
  // explicit choice, else OS preference, applied pre-paint (A-02).
  // This header only flips the store theme via the toggle below.
  // Remember the previous public path so closing a legal document
  // returns to the page that linked to it (SPA navigation leaves
  // document.referrer pointing at the original page load).
  React.useEffect(() => {
    if (!pathname) return
    try {
      const cur = sessionStorage.getItem('swasth-cur-path')
      if (cur && cur !== pathname) sessionStorage.setItem('swasth-prev-path', cur)
      sessionStorage.setItem('swasth-cur-path', pathname)
    } catch {
      // storage unavailable: legal close falls back to the landing
    }
  }, [pathname])
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  // prefetch={false} on chrome links: on Slow 4G, prefetching five
  // routes from the header competed with LCP; navigation still loads
  // on tap with shared chunks already cached.
  const nav = [
    { href: '/medicines', label: t('pub2.nav.medicines') },
    { href: '/doctors', label: t('pub2.nav.doctors') },
    { href: '/labs', label: t('pub2.nav.lab') },
    { href: '/pharmacies', label: t('pub.nav.pharmacy') },
    { href: '/help', label: t('pub.nav.help') },
  ]
  return (
    <header
      className={`sticky top-0 z-40 border-b bg-sw-cream/80 pt-safe dark:bg-[#071f1b]/85 text-sw-ink backdrop-blur-xl backdrop-saturate-150 transition-shadow duration-300 ease-out ${
        scrolled ? 'border-sw-hairline shadow-[0_18px_36px_-28px_rgba(11,59,54,0.55)]' : 'border-sw-hairline/60'
      }`}
    >
      <div className="mx-auto flex w-full max-w-7xl items-center gap-x-4 px-5 py-1.5 sm:gap-x-6 sm:px-6 sm:py-2.5 lg:px-8">
        <Link
          href="/"
          prefetch={false}
          className="flex min-h-12 shrink-0 items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          aria-label={t('pub.aria.home')}
        >
          <Wordmark label={t('app.name')} size="lg" tone="dark" />
        </Link>
        <nav aria-label={t('pub.aria.nav')} className="hidden flex-1 items-center justify-center gap-2 md:flex">
          {nav.map((i, idx) => {
            const active = pathname === i.href || (i.href !== '/' && pathname?.startsWith(`${i.href}/`))
            return (
              <Link
                key={`${i.href}-${idx}`}
                href={i.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                className={`relative inline-flex min-h-12 items-center rounded-full px-4 text-sm font-semibold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${
                  active ? 'bg-sw-forest text-white shadow-[0_12px_24px_-14px_rgba(11,59,54,0.7)] dark:bg-sw-lime dark:text-sw-forest' : 'text-sw-muted hover:bg-sw-mint hover:text-sw-forest'
                }`}
              >
                {i.label}
                {active ? <span aria-hidden className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-sw-lime dark:bg-sw-forest" /> : null}
              </Link>
            )
          })}
        </nav>
        <LanguageMenu className="ms-auto hidden md:block" />
        <LargeTextToggle label={t('a11y.largeText')} className="ms-auto hidden md:flex" />
        {/* Voice navigation (patient section): say a page, it opens.
            Desktop in the main row; phones get it in the rail row below
            so the main row never overflows. */}
        <VoiceNavButton surface="public" className="ms-auto hidden md:block" />
        <button
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={t('pubv2.toggleTheme')}
          aria-pressed={theme === 'dark'}
          className="pressable ms-auto hidden h-12 w-12 shrink-0 items-center justify-center rounded-full border border-input bg-sw-card text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 md:ms-0 md:flex"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
        </button>
        {/* prefetch off: /login pulls the whole AppShell chunk set;
            prefetching it from every public page competed with LCP
            on Slow 4G (~64 KB unused JS in Lighthouse). */}
        <Link
          href="/login"
          prefetch={false}
          className="group pressable ms-auto inline-flex min-h-12 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-full bg-sw-forest py-1.5 pe-1.5 ps-5 text-base font-bold text-white shadow-[0_14px_28px_-18px_rgba(11,59,54,0.7)] outline-none transition duration-200 ease-out hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 md:ms-0"
        >
          {t('pub.nav.login')}
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden>
            <ArrowRight className="h-5 w-5 rtl:-scale-x-100" />
          </span>
        </Link>
      </div>
      {/* Phone: controls compressed into their own row, nav rail gets
          the full width below it — sharing one row squeezed the rail
          to ~59px at 390px (0 at 320px) and clipped the first pill. */}
      <div className="flex items-center gap-1.5 px-4 pb-1 md:hidden">
        <VoiceNavButton surface="public" align="start" className="max-[430px]:[&_button]:h-10 max-[430px]:[&_button]:min-w-10" />
        <LanguageMenu align="start" className="min-w-0 flex-1 [&>button]:w-full [&>button]:justify-center [&>button]:gap-1 [&>button]:px-2 [&>button>span]:max-w-none max-[380px]:[&_svg]:hidden max-[380px]:[&>button]:text-xs" />
        <LargeTextToggle label={t('a11y.largeText')} className="max-[430px]:h-10 max-[430px]:w-10" />
        <button
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={t('pubv2.toggleTheme')}
          aria-pressed={theme === 'dark'}
          className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-input bg-sw-card text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 max-[430px]:h-10 max-[430px]:w-10"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
        </button>
      </div>
      <div className="px-4 pb-2 md:hidden">
        <nav ref={railRef} aria-label={t('pub.aria.nav')} className="sw-phone-rail flex w-full gap-1.5 overflow-x-auto">
        {nav.map((i, idx) => {
          const active = pathname === i.href || (i.href !== '/' && pathname?.startsWith(`${i.href}/`))
          return (
            <Link
              key={`m-${i.href}-${idx}`}
              href={i.href}
              prefetch={false}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${
                active ? 'bg-sw-forest text-white dark:bg-sw-lime dark:text-sw-forest' : 'bg-sw-card text-sw-forest'
              }`}
            >
              {i.label}
            </Link>
          )
        })}
        </nav>
      </div>
    </header>
  )
}

export function PublicFooter() {
  const t = useT()
  const linkCls =
    'inline-flex min-h-11 items-center text-base font-medium text-sw-cream/85 outline-none transition-colors duration-200 hover:text-white focus-visible:rounded-md focus-visible:ring-[3px] focus-visible:ring-sw-lime/60'
  const col = (label: string, links: { href: string; label: string }[], wide = false) => (
    <nav aria-label={label}>
      <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-sw-lime">{label}</h2>
      <ul className={wide ? 'mt-3 grid grid-cols-1 gap-x-6 min-[480px]:grid-cols-2' : 'mt-3 flex flex-col'}>
        {links.map((l) => (
          <li key={`${l.href}-${l.label}`}>
            <Link className={linkCls} href={l.href} prefetch={false}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  )
  const trust = [t('pub.trust.licence'), t('pub.trust.rx'), t('pub.trust.voice')].map((x) => x.replace(/^✓\s*/, ''))
  return (
    <footer className="relative mt-4 overflow-hidden rounded-t-[2.5rem] bg-[linear-gradient(180deg,#0b3b36,#06231f)] px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-12 text-white sm:px-6 sm:pb-12 sm:pt-14 lg:px-8">
      <div className="relative mx-auto max-w-7xl">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.25fr_0.8fr_0.8fr_1.55fr] md:gap-12">
          <div>
            <Wordmark label={t('app.name')} size="xl" tone="light" />
            <p className="mt-5 max-w-sm text-base leading-relaxed text-sw-cream/85">{t('pub.foot.desc')}</p>
            <ul className="mt-6 space-y-2.5">
              {trust.map((x) => (
                <li key={x} className="flex items-center gap-2.5 text-sm font-semibold text-sw-cream/85">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sw-lime/20 text-sw-lime">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  {x}
                </li>
              ))}
            </ul>
          </div>
          {col(t('pub.foot.services'), [
            { href: '/medicines', label: t('pub2.nav.medicines') },
            { href: '/doctors', label: t('pub2.nav.doctors') },
            { href: '/labs', label: t('pub2.nav.lab') },
            { href: '/pharmacies', label: t('pub.foot.pharmacyNetwork') },
            { href: '/help', label: t('pub.foot.helpFaq') },
          ])}
          {col(t('pub2.partner.eyebrow'), [
            { href: '/partner-apply?role=PHARMACY', label: t('pub.foot.register') },
            { href: '/login', label: t('pub.foot.login') },
          ])}
          {col(t('pub6.legal.eyebrow'), [
            { href: '/legal/privacy', label: t('pub.foot.privacy') },
            { href: '/legal/terms', label: t('pub.foot.terms') },
            { href: '/legal/refund', label: t('pub.foot.refund') },
            { href: '/legal/shipping', label: t('pub6.legal.shipping') },
            { href: '/legal/disclaimer', label: t('pub6.legal.disclaimer') },
            { href: '/legal/accessibility', label: t('pub.foot.accessibility') },
            { href: '/legal/cookie', label: t('pub6.legal.cookie') },
            { href: '/legal/acceptable-use', label: t('pub6.legal.acceptableUse') },
            { href: '/legal/security', label: t('pub6.legal.security') },
            { href: '/legal/responsible-disclosure', label: t('pub6.legal.responsibleDisclosure') },
          ], true)}
        </div>
        <div className="mt-14 flex flex-wrap items-end justify-between gap-4 border-t border-white/15 pt-7">
          <span className="text-sm text-sw-cream/75">{t('pub.foot.made')}</span>
        </div>
      </div>
    </footer>
  )
}
