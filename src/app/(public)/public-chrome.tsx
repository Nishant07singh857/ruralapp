'use client'
// Public chrome — showcase §1 exact structure: frosted cream sticky
// bar, clean "Swasth." wordmark (24px), quiet centre links, Login
// arrow-chip pill. NO language selector in chrome (owner rule
// 2026-12-16; language lives in Profile/Settings, default English).
// Footer: deep-forest, 36px top radius, pill links (showcase footer).
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowUpRight, Home, Mic, Phone, Pill, Store, User } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'

export function PublicHeader() {
  const t = useT()
  const pathname = usePathname()
  const nav = [
    { href: '/medicines', label: t('pub2.nav.medicines') },
    { href: '/doctors', label: t('pub2.nav.doctors') },
    { href: '/doctors', label: t('pub2.nav.lab') },
    { href: '/pharmacies', label: t('pub.nav.pharmacy') },
    { href: '/help', label: t('pub.nav.help') },
  ]
  return (
    <header className="sticky top-0 z-40 border-b border-sw-hairline/80 bg-sw-cream/95 pt-safe text-sw-ink">
      <div className="mx-auto flex w-full max-w-7xl items-center gap-x-6 px-4 py-2.5 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex min-h-12 shrink-0 items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          aria-label={t('pub.aria.home')}
        >
          <Wordmark label={t('app.name')} size="lg" tone="dark" />
        </Link>
        <nav aria-label={t('pub.aria.nav')} className="hidden flex-1 items-center justify-center gap-1 md:flex">
          {nav.map((i, idx) => (
            <Link
              key={`${i.href}-${idx}`}
              href={i.href}
              aria-current={pathname === i.href ? 'page' : undefined}
              className="inline-flex min-h-12 items-center rounded-full px-4 text-[15px] font-semibold text-sw-muted outline-none transition-colors duration-200 ease-out hover:bg-sw-mint hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            >
              {i.label}
            </Link>
          ))}
        </nav>
        <Link
          href="/login"
          className="pressable ms-auto inline-flex min-h-12 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-full bg-sw-forest py-1.5 pe-1.5 ps-5 text-base font-bold text-white outline-none transition duration-200 ease-out hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 md:ms-0"
        >
          {t('pub.nav.login')}
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
            <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
          </span>
        </Link>
      </div>
    </header>
  )
}

export function PublicFooter() {
  const t = useT()
  const pathname = usePathname()
  const linkCls =
    'inline-flex min-h-12 items-center rounded-full border border-white/25 px-4 text-[15px] font-semibold text-sw-cream/85 outline-none transition duration-200 ease-out hover:border-white/50 hover:bg-white/10 hover:text-white focus-visible:ring-[3px] focus-visible:ring-sw-lime/60'
  const col = (label: string, links: { href: string; label: string }[]) => (
    <nav aria-label={label}>
      <h2 className="text-xs font-extrabold uppercase tracking-[0.18em] text-sw-lime">✦ {label}</h2>
      <ul className="mt-4 flex flex-wrap gap-2">
        {links.map((l) => (
          <li key={`${l.href}-${l.label}`}>
            <Link className={linkCls} href={l.href}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  )
  return (
    <>
      <footer className="mt-4 rounded-t-[2.25rem] bg-sw-forest-deep px-4 pb-28 pt-14 text-white sm:px-6 sm:pb-12 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-12 md:grid-cols-[1.3fr_1fr_1fr]">
            <div>
              <Wordmark label={t('app.name')} size="xl" tone="light" />
              <p className="mt-5 max-w-sm text-base leading-relaxed text-sw-cream/75">{t('pub.foot.desc')}</p>
              <p className="mt-6">
                <a
                  href="tel:112"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full border border-white/25 px-4 text-base font-bold text-sw-lime outline-none transition duration-200 ease-out hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-lime/60"
                >
                  <Phone className="h-5 w-5" aria-hidden /> 112 · {t('pub.foot.emergency')}
                </a>
              </p>
            </div>
            {col(t('pub.foot.services'), [
              { href: '/medicines', label: t('pub2.nav.medicines') },
              { href: '/doctors', label: t('pub2.nav.doctors') },
              { href: '/doctors', label: t('pub2.nav.lab') },
              { href: '/pharmacies', label: t('pub.foot.pharmacyNetwork') },
              { href: '/help', label: t('pub.foot.helpFaq') },
            ])}
            {col(t('pub.foot.partners'), [
              { href: '/register?role=PHARMACY', label: t('pub.foot.register') },
              { href: '/login', label: t('pub.foot.login') },
              { href: '/accessibility', label: t('pub.foot.accessibility') },
              { href: '/legal/privacy', label: t('pub.foot.privacy') },
              { href: '/legal/terms', label: t('pub.foot.terms') },
              { href: '/legal/refund', label: t('pub.foot.refund') },
            ])}
          </div>
          <div className="mt-14 flex flex-wrap items-end justify-between gap-4 border-t border-white/15 pt-7">
            <span className="text-sm text-sw-cream/60">{t('pub.foot.made')}</span>
            <span aria-hidden className="select-none text-5xl font-extrabold leading-none tracking-[-0.03em] text-white/15">
              Swasth.
            </span>
          </div>
        </div>
      </footer>
      <nav aria-label={t('pub.aria.navMobile')} className="bottom-nav">
        <Link href="/" aria-current={pathname === '/' ? 'page' : undefined}><Home className="h-5 w-5" aria-hidden />{t('pub.nav.home')}</Link>
        <Link href="/medicines" aria-current={pathname === '/medicines' ? 'page' : undefined}><Pill className="h-5 w-5" aria-hidden />{t('pub2.nav.medicines')}</Link>
        <Link href="/" aria-label={t('toggle.voice')}><span className="mic-fab"><Mic className="h-6 w-6" aria-hidden /></span>{t('toggle.voiceShort')}</Link>
        <Link href="/pharmacies" aria-current={pathname === '/pharmacies' ? 'page' : undefined}><Store className="h-5 w-5" aria-hidden />{t('pub.nav.pharmacy')}</Link>
        <Link href="/login" aria-current={pathname === '/login' ? 'page' : undefined}><User className="h-5 w-5" aria-hidden />{t('pub.nav.login')}</Link>
      </nav>
    </>
  )
}
