'use client'
// Public chrome — showcase §1 exact structure: frosted cream sticky
// bar, clean "Swasth." wordmark (24px), quiet centre links, Login
// arrow-chip pill. Language selector pill lives here too (default
// English always, owner rule 2026-12-24; Hindi is an explicit
// pre-login choice) —
// in the main row on ≥md, pinned at the start of the phone nav rail
// below that so the header never overflows or cuts it off.
// Footer: deep-forest, 36px top radius, pill links (showcase footer).
// Phones: only the compact top row sticks; the five destinations sit
// bottom nav (4 mains, icon+name, selected filled green) with the
// rest in the three-line drawer (owner rule 2026-12-29).
import * as React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowRight, FlaskConical, HeartPulse, Home, LifeBuoy, Menu, Moon, Pill, Stethoscope, Store, Sun, X } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { BetaNotice } from '@/components/app/common/beta-notice'
import { LargeTextToggle } from '@/components/design/large-text-toggle'
import { VoiceNavButton } from '@/components/app/common/voice-nav'
import { useRegisterServiceWorker } from '@/lib/offline/register-sw'
import { useTheme } from '@/components/app/theme-provider'
import { legalEntityDetails, supportContact } from '@/lib/legal-entity'

export function PublicHeader() {
  useRegisterServiceWorker()
  const t = useT()
  const pathname = usePathname()
  const theme = useAppStore((s) => s.theme)
  // Direct apply+persist: a tap before ThemeProvider's mount
  // resolution used to be overwritten by it (mobile dark-toggle
  // no-op, re-audit). useTheme writes the explicit choice first.
  const { toggleTheme } = useTheme()
  const [scrolled, setScrolled] = React.useState(false)
  const [drawer, setDrawer] = React.useState(false)
  React.useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false) }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [drawer])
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
    { href: '/medicines', label: t('pub2.nav.medicines'), icon: Pill },
    { href: '/doctors', label: t('pub2.nav.doctors'), icon: Stethoscope },
    { href: '/labs', label: t('pub2.nav.lab'), icon: FlaskConical },
    { href: '/pharmacies', label: t('pub.nav.pharmacy'), icon: Store },
    { href: '/help', label: t('pub.nav.help'), icon: LifeBuoy },
  ]
  return (
    <>
    <header
      className={`sticky top-0 z-40 border-b bg-sw-cream pt-safe dark:bg-background text-sw-ink backdrop-blur-xl backdrop-saturate-150 transition-shadow duration-300 ease-out ${
        scrolled ? 'border-sw-hairline shadow-[0_18px_36px_-28px_rgba(11,59,54,0.55)]' : 'border-sw-hairline/60'
      }`}
    >
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-1 max-sm:flex-nowrap max-sm:gap-x-1 max-sm:px-3 sm:gap-x-4 sm:px-6 sm:gap-x-4 sm:px-6 sm:py-2.5 lg:px-8">
        <button
          type="button"
          onClick={() => setDrawer(true)}
          aria-label={t('pub.aria.nav')}
          aria-expanded={drawer}
          className="pressable flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 lg:hidden"
        >
          <Menu className="h-6 w-6" aria-hidden />
        </button>
        <Link
          href="/"
          prefetch={false}
          className="flex min-h-11 shrink-0 items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 max-sm:[&_span]:text-[1.125rem] sm:min-h-12"
          aria-label={t('pub.aria.home')}
        >
          <Wordmark label={t('app.name')} size="lg" tone="dark" />
        </Link>
        <nav aria-label={t('pub.aria.nav')} className="hidden min-w-0 flex-1 items-center justify-center gap-1 xl:flex">
          {nav.map((i, idx) => {
            const active = pathname === i.href || (i.href !== '/' && pathname?.startsWith(`${i.href}/`))
            return (
              <Link
                key={`${i.href}-${idx}`}
                href={i.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                className={`relative inline-flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-sm font-semibold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${
                  active ? 'bg-sw-forest text-white shadow-[0_12px_24px_-14px_rgba(11,59,54,0.7)] dark:bg-sw-lime dark:text-sw-forest' : 'text-sw-muted hover:bg-sw-mint hover:text-sw-forest'
                }`}
              >
                {i.label}
                {active ? <span aria-hidden className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-sw-lime dark:bg-sw-forest" /> : null}
              </Link>
            )
          })}
        </nav>
        <LanguageMenu className="ms-auto hidden shrink-0 xl:block" />
        <LargeTextToggle label={t('a11y.largeText')} className="hidden shrink-0 xl:flex" />
        {/* Voice navigation (patient section): say a page, it opens.
            Desktop in the main row; phones get it in the rail row below
            so the main row never overflows. */}
        <VoiceNavButton surface="public" className="hidden shrink-0 xl:block" />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={t('pubv2.toggleTheme')}
          aria-pressed={theme === 'dark'}
          className="pressable hidden h-12 w-12 shrink-0 items-center justify-center rounded-full border border-input bg-sw-card text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 xl:flex"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
        </button>
        {/* Phone: language stays visible in the main row (compact
            header, re-audit: the old 3-row sticky bar ate ~190px). */}
        <VoiceNavButton surface="public" align="end" className="ms-auto shrink-0 xl:hidden [&_button]:h-11 [&_button]:min-h-11 [&_button]:min-w-11" />
        <LanguageMenu align="center" className="shrink-0 xl:hidden [&>button]:min-h-11 [&>button]:max-w-[9.5rem] [&>button]:px-2.5 max-sm:[&>button]:px-2 max-sm:[&>button]:text-sm max-[430px]:[&_svg:first-child]:hidden" />
        {/* prefetch off: /login pulls the whole AppShell chunk set;
            prefetching it from every public page competed with LCP
            on Slow 4G (~64 KB unused JS in Lighthouse). */}
        <Link
          href="/login"
          prefetch={false}
          className="group pressable inline-flex min-h-11 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-full bg-sw-forest py-1.5 pe-1.5 ps-4 text-base font-bold text-white shadow-[0_14px_28px_-18px_rgba(11,59,54,0.7)] outline-none transition duration-200 ease-out hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 max-sm:ps-3.5 max-sm:pe-3.5 sm:min-h-12 sm:ps-5"
        >
          {t('pub.nav.login')}
          <span className="hidden h-9 w-9 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 min-[430px]:flex rtl:group-hover:-translate-x-0.5" aria-hidden>
            <ArrowRight className="h-5 w-5 rtl:-scale-x-100" />
          </span>
        </Link>
      </div>
    </header>
    {/* Beta language: say on the page that text falls back to Hindi
        (re-audit 7) — not only inside the language menu. */}
    <BetaNotice />
    {/* Phone nav strip (fix round 4): NOT sticky — only the compact
        top row above sticks (~52px, was a 112px two-row sticky bar).
        All five destinations sit in one equal grid with icon + full
        label always visible; the old scrolling rail showed ~1.3
        chips and clipped the active label mid-word. Voice / large
        text / theme sit in a quiet toolbar under the grid. */}
    <div className="hidden border-b border-sw-hairline/70 bg-sw-cream text-sw-ink dark:bg-background lg:block xl:hidden">
      {/* Fix round 5: the active state is a pill behind the ICON only
          (Material-style indicator), never a tall oval behind icon +
          label — "Medicines"/"Pharmacy" spilled across that oval's
          boundary. Labels sit on the plain strip, full width, and the
          cell is shorter; voice / large-text / theme share one compact
          labelled row instead of a floating unlabelled toolbar, so
          pre-hero chrome drops from ~194px to ~165px. */}
      {/* Same nav grid on EVERY page incl. home (report §4: mobile
          header consistency) — home no longer drops navigation. */}
      <nav aria-label={t('pub.aria.nav')} className="mx-auto grid max-w-2xl grid-cols-7 px-1 py-1">
        {nav.map((i) => {
          const active = pathname === i.href || (i.href !== '/' && pathname?.startsWith(`${i.href}/`))
          return (
            <Link
              key={`m-${i.href}`}
              href={i.href}
              prefetch={false}
              aria-current={active ? 'page' : undefined}
              className={`pressable flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-0.5 text-center outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${
                active ? 'text-sw-forest dark:text-sw-lime' : 'text-sw-muted hover:text-sw-forest dark:text-sw-cream/75 dark:hover:text-sw-cream'
              }`}
            >
              <span
                aria-hidden
                className={`flex h-7 w-11 items-center justify-center rounded-full transition duration-200 ease-out ${
                  active ? 'bg-sw-forest text-white shadow-[0_10px_20px_-14px_rgba(11,59,54,0.8)] dark:bg-sw-lime dark:text-sw-forest' : ''
                }`}
              >
                <i.icon className="h-[1.125rem] w-[1.125rem] shrink-0" />
              </span>
              <span className={`max-w-full whitespace-nowrap text-[0.6875rem] leading-tight ${active ? 'font-bold' : 'font-semibold'}`}>{i.label}</span>
            </Link>
          )
        })}
        <span className="flex flex-col items-center justify-center gap-0.5">
          <LargeTextToggle label={t('a11y.largeText')} className="h-11 w-11 border-0 bg-transparent shadow-none" />
          <span aria-hidden className="-mt-1 text-[11px] font-semibold leading-tight text-sw-muted">{t('a11y.largeTextShort')}</span>
        </span>
        <span className="flex flex-col items-center justify-center gap-0.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t('pubv2.toggleTheme')}
            aria-pressed={theme === 'dark'}
            className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
          </button>
          <span aria-hidden className="-mt-1 text-[11px] font-semibold leading-tight text-sw-muted">{t('theme.label')}</span>
        </span>
      </nav>
    </div>
    {/* Phone drawer (owner rule): three-line menu holds Home and
        every remaining section — bottom nav carries only the four
        main destinations, never a "More" item. */}
    {drawer ? (
      <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t('pub.aria.nav')}>
        <button type="button" aria-label={t('common.close')} onClick={() => setDrawer(false)} className="absolute inset-0 bg-sw-forest-deep/50 backdrop-blur-[2px]" />
        <div className="absolute inset-y-0 start-0 flex w-[86%] max-w-sm flex-col overflow-y-auto bg-sw-cream pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-safe shadow-[24px_0_64px_-32px_rgba(7,42,38,0.65)] dark:bg-background">
          <div className="flex items-center justify-between px-5 py-4">
            <Wordmark label={t('app.name')} size="lg" tone="dark" />
            <button type="button" onClick={() => setDrawer(false)} aria-label={t('common.close')} className="pressable flex h-11 w-11 items-center justify-center rounded-full border border-sw-hairline bg-sw-card text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <nav aria-label={t('pub.aria.nav')} className="px-3">
            {[
              { href: '/', label: t('pub.nav.home'), icon: Home },
              ...nav,
              { href: '/app', label: t('pub2.nav.plans'), icon: HeartPulse },
            ].map((i) => {
              const active = i.href === '/' ? pathname === '/' : pathname === i.href || pathname?.startsWith(`${i.href}/`)
              return (
                <Link key={`d-${i.href}`} href={i.href} prefetch={false} onClick={() => setDrawer(false)} aria-current={active ? 'page' : undefined}
                  className={`pressable flex min-h-14 items-center gap-3.5 rounded-2xl px-3.5 text-base font-bold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${active ? 'bg-sw-forest text-white' : 'text-sw-ink hover:bg-sw-mint'}`}>
                  <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${active ? 'bg-white/15 text-sw-lime' : 'bg-sw-mint text-sw-forest'}`}>
                    <i.icon className="h-5 w-5" />
                  </span>
                  {i.label}
                </Link>
              )
            })}
          </nav>
          <div className="mx-5 mt-5 flex flex-wrap items-center gap-3 border-t border-sw-hairline pt-5">
            <LanguageMenu align="start" className="[&>button]:min-h-11" />
            <LargeTextToggle label={t('a11y.largeText')} className="h-11 w-11" />
            <button type="button" onClick={toggleTheme} aria-label={t('pubv2.toggleTheme')} aria-pressed={theme === 'dark'}
              className="pressable flex h-11 w-11 items-center justify-center rounded-full border border-input bg-sw-card text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
            </button>
          </div>
          <div className="px-5 pt-5">
            <Link href="/login" prefetch={false} onClick={() => setDrawer(false)}
              className="pressable flex min-h-14 items-center justify-center rounded-full bg-sw-forest text-base font-bold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
              {t('pub.nav.login')}
            </Link>
          </div>
        </div>
      </div>
    ) : null}
    {/* Phone bottom nav (owner rule): four main destinations,
        icon + name always, selected filled green. */}
    <nav aria-label={t('pub.aria.nav')} className="fixed inset-x-0 bottom-0 z-40 border-t border-sw-hairline bg-sw-cream/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:bg-background/95 lg:hidden">
      <div className="mx-auto grid max-w-md grid-cols-4 px-2 py-1.5">
        {[
          { href: '/', label: t('pub.nav.home'), icon: Home },
          { href: '/medicines', label: t('pub2.nav.medicines'), icon: Pill },
          { href: '/doctors', label: t('pub2.nav.doctors'), icon: Stethoscope },
          { href: '/labs', label: t('pub2.nav.lab'), icon: FlaskConical },
        ].map((i) => {
          const active = i.href === '/' ? pathname === '/' : pathname === i.href || pathname?.startsWith(`${i.href}/`)
          return (
            <Link key={`b-${i.href}`} href={i.href} prefetch={false} aria-current={active ? 'page' : undefined}
              className={`pressable flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-center outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${active ? 'bg-sw-forest text-white shadow-[0_12px_24px_-14px_rgba(11,59,54,0.8)]' : 'text-sw-muted hover:text-sw-forest dark:text-sw-cream/75'}`}>
              <i.icon className="h-6 w-6 shrink-0" aria-hidden />
              <span className={`max-w-full whitespace-nowrap text-xs leading-tight ${active ? 'font-bold' : 'font-semibold'}`}>{i.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
    </>
  )
}

export function PublicFooter() {
  const t = useT()
  const linkCls =
    '-mx-2 inline-flex min-h-11 min-w-11 items-center rounded-[10px] px-2 text-[0.9375rem] font-medium text-sw-cream/85 sm:min-h-12 sm:min-w-12 sm:text-base outline-none transition-colors duration-200 hover:text-white focus-visible:ring-[3px] focus-visible:ring-sw-lime/60'
  const col = (label: string, links: { href: string; label: string }[], wide = false, className = '') => (
    <nav aria-label={label} className={className}>
      <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-sw-lime">{label}</h2>
      <ul className={wide ? 'mt-2 grid grid-cols-2 gap-x-8' : 'mt-3 flex flex-col'}>
        {links.map((l) => (
          <li key={`${l.href}-${l.label}`}>
            <Link className={linkCls} href={l.href} prefetch={false}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  )
  const legalLinks = [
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
  ]
  const serviceLinks = [
    { href: '/medicines', label: t('pub2.nav.medicines') },
    { href: '/doctors', label: t('pub2.nav.doctors') },
    { href: '/labs', label: t('pub2.nav.lab') },
    { href: '/pharmacies', label: t('pub.foot.pharmacyNetwork') },
    { href: '/help', label: t('pub.foot.helpFaq') },
  ]
  const partnerLinks = [
    { href: '/partner-apply?role=PHARMACY', label: t('pub.foot.register') },
    { href: '/login', label: t('pub.foot.login') },
  ]
  const entity = legalEntityDetails()
  const support = supportContact()
  return (
    <footer className="relative mt-4 overflow-hidden rounded-t-[1.5rem] border-t-2 border-sw-lime/70 bg-[linear-gradient(180deg,var(--sw-forest),#06231f)] px-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-10 pt-8 text-white sm:rounded-t-[2rem] sm:px-6 sm:pb-10 sm:pt-14 lg:px-8">
      <div className="relative mx-auto max-w-7xl">
        {/* Phones (re-audit 5): services + partner side by side and
            legal collapsed behind one disclosure — the old single
            column ran ~17 full-height links. Desktop unchanged. */}
        <div className="grid gap-6 sm:gap-8 md:grid-cols-2 lg:grid-cols-[1.25fr_0.8fr_0.8fr_1.55fr] lg:gap-0">
          <div className="lg:pe-10">
            <Wordmark label={t('app.name')} size="xl" tone="light" />
            <p className="mt-4 max-w-sm text-base leading-relaxed text-sw-cream/85 sm:mt-5">{t('pub.foot.desc')}</p>
            <LanguageMenu align="start" className="mt-5 w-fit [&>button]:border-white/25 [&>button]:bg-white/5 [&>button]:text-sw-cream" />
          </div>
          {/* Phones (re-audit 7): compact wrapped link rows instead of
              two tall columns — the column version ran ~650px with a
              half-empty partner column. Desktop keeps the columns. */}
          <div className="grid grid-cols-2 border-y border-white/10 md:hidden">
            {[
              { label: t('pub.foot.services'), links: serviceLinks },
              { label: t('pub2.partner.eyebrow'), links: partnerLinks },
            ].map((group, gi) => (
              <nav key={group.label} aria-label={group.label} className={gi > 0 ? 'border-s border-white/10 ps-5' : 'pe-3'}>
                <h2 className="pt-4 text-sm font-bold uppercase tracking-[0.14em] text-sw-lime">{group.label}</h2>
                <ul className="mt-1 flex flex-col pb-3">
                  {group.links.map((l) => (
                    <li key={`${l.href}-${l.label}`}>
                      <Link className={linkCls} href={l.href} prefetch={false}>{l.label}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <div className="hidden md:contents">
            {col(t('pub.foot.services'), serviceLinks, false, 'lg:border-s lg:border-white/10 lg:px-8')}
            {col(t('pub2.partner.eyebrow'), partnerLinks, false, 'lg:border-s lg:border-white/10 lg:px-8')}
          </div>
          <details className="group md:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold uppercase tracking-[0.14em] text-sw-lime outline-none marker:hidden focus-visible:ring-[3px] focus-visible:ring-sw-lime/60 [&::-webkit-details-marker]:hidden">
              {t('pub6.legal.eyebrow')}
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/25 text-lg leading-none text-sw-cream transition duration-300 ease-out group-open:rotate-45">+</span>
            </summary>
            <nav aria-label={t('pub6.legal.eyebrow')}>
              <ul className="mt-1 grid grid-cols-2 gap-x-6">
                {legalLinks.map((l) => (
                  <li key={`${l.href}-${l.label}`}>
                    <Link className={linkCls} href={l.href} prefetch={false}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          </details>
          {col(t('pub6.legal.eyebrow'), legalLinks, true, 'hidden md:block lg:border-s lg:border-white/10 lg:ps-8')}
        </div>
        {/* Emergency + public support (report §3.6/§4): 112 always
            reachable from the footer; support email/phone render
            only when the owner publishes them (legal-entity config)
            — otherwise the honest no-public-contact line, never an
            invented mailbox or number. */}
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/15 pt-5 sm:mt-12">
          <a href="tel:112" className="pressable inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-4 font-bold text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-lime/70">
            {t('pub.doc.em.t')}: 112
          </a>
          {support.published ? (
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-sw-cream/85">
              {support.email ? (
                <a href={`mailto:${support.email}`} className="pressable inline-flex min-h-12 items-center break-all rounded-full font-bold text-sw-lime underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-lime/70">{support.email}</a>
              ) : null}
              {support.phone ? (
                <a href={`tel:${support.phoneHref}`} className="pressable inline-flex min-h-12 items-center whitespace-nowrap rounded-full font-bold text-sw-lime underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-lime/70">{support.phone}</a>
              ) : null}
              {support.hours ? <span>{support.hours}</span> : null}
            </span>
          ) : (
            <span className="max-w-xl text-base leading-relaxed text-sw-cream/85">{t('pub6.contact.noPublic')}</span>
          )}
        </div>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-white/15 pt-4 sm:mt-14 sm:pt-7">
          {/* Honest entity line: the registered name appears only
              once the owner publishes it (legal-entity config) —
              never an invented company. */}
          <span className="text-sm text-sw-cream/75">
            © {new Date().getFullYear()} {entity.entityName ?? 'Swasth'} · {t('pub.foot.made')}
          </span>
        </div>
        {/* footer.design dark+grid pick: quiet giant wordmark at the
            very bottom, watermark only — legal/support above stays
            the message. */}
        <p aria-hidden className="pointer-events-none -mb-3 mt-8 select-none text-center text-[clamp(4.5rem,14vw,11rem)] font-bold leading-[0.85] tracking-[-0.03em] text-white/[0.07]">
          {t('app.name')}
        </p>
      </div>
    </footer>
  )
}
