'use client'
// Clevaro chrome: transparent nav over the homepage hero (clean
// "Swasth." wordmark, centre links, white pill CTA); cream sticky bar
// on inner public pages. Inset rounded deep-green footer. All copy via
// i18n so the language toggle converts chrome too.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowUpRight, Home, Mic, Phone, Pill, Store, User } from 'lucide-react'
import { TopToggles } from '@/components/app/common/top-toggles'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'

export function PublicHeader() {
  const t = useT()
  const pathname = usePathname()
  const onHome = pathname === '/'
  const nav = [
    { href: '/medicines', label: t('pub2.nav.medicines') },
    { href: '/doctors', label: t('pub2.nav.doctors') },
    { href: '/doctors', label: t('pub2.nav.lab') },
    { href: '/app', label: t('pub2.nav.plans') },
  ]
  return (
    <header
      className={
        onHome
          ? 'absolute inset-x-0 top-0 z-40 pt-safe text-white'
          : 'sticky top-0 z-40 border-b border-sw-hairline bg-sw-cream/95 pt-safe text-sw-ink backdrop-blur'
      }
    >
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-2 px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
        <Link href="/" className="flex min-h-12 items-center" aria-label={t('pub.aria.home')}>
          <Wordmark label={t('app.name')} size="lg" tone={onHome ? 'light' : 'dark'} />
        </Link>
        <nav aria-label={t('pub.aria.nav')} className="order-3 hidden w-full items-center justify-center gap-1 md:order-none md:flex md:w-auto md:flex-1">
          {nav.map((i, idx) => (
            <Link
              key={`${i.href}-${idx}`}
              href={i.href}
              aria-current={pathname === i.href ? 'page' : undefined}
              className={`pressable inline-flex min-h-12 items-center rounded-full px-4 text-base font-semibold transition ${
                onHome ? 'text-white/90 hover:bg-white/15 hover:text-white' : 'text-sw-ink/80 hover:bg-sw-mint hover:text-sw-forest'
              }`}
            >
              {i.label}
            </Link>
          ))}
        </nav>
        <div className="ms-auto flex min-w-0 items-center gap-2 md:ms-0">
          <TopToggles compact hideVoice />
          <Link
            href="/login"
            className={`hidden min-h-12 items-center rounded-full px-4 text-base font-semibold sm:inline-flex ${
              onHome ? 'text-white hover:bg-white/15' : 'text-sw-forest hover:bg-sw-mint'
            }`}
          >
            {t('pub.nav.login')}
          </Link>
          <Link
            href="/medicines"
            className={`inline-flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-full py-1.5 pe-1.5 ps-4 text-[15px] sm:ps-5 sm:text-base font-bold transition active:scale-[0.98] ${
              onHome ? 'bg-white text-sw-forest hover:bg-sw-mint' : 'bg-sw-forest text-white hover:opacity-90'
            }`}
          >
            {t('pub2.nav.order')}
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
              <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
            </span>
          </Link>
        </div>
      </div>
    </header>
  )
}

export function PublicFooter() {
  const t = useT()
  const pathname = usePathname()
  const linkCls = 'pressable inline-flex min-h-12 items-center rounded-full text-base font-medium text-white/85 transition hover:text-white hover:underline'
  return (
    <>
      <div className="bg-sw-cream px-3 pb-3 pt-2 sm:px-5 sm:pb-5">
        <footer className="mx-auto max-w-7xl rounded-[2rem] bg-sw-forest px-6 py-10 text-white sm:px-10 sm:py-12">
          <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
            <div>
              <Wordmark label={t('app.name')} size="lg" tone="light" />
              <p className="mt-4 max-w-sm text-base leading-relaxed text-white/80">{t('pub.foot.desc')}</p>
              <p className="mt-4">
                <a href="tel:112" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white/10 px-4 text-base font-bold text-sw-lime">
                  <Phone className="h-5 w-5" aria-hidden /> 112 · {t('pub.foot.emergency')}
                </a>
              </p>
            </div>
            <nav aria-label={t('pub.aria.services')}>
              <h2 className="text-sm font-bold text-sw-lime">✦ {t('pub.foot.services')}</h2>
              <ul className="mt-3">
                <li><Link className={linkCls} href="/medicines">{t('pub2.nav.medicines')}</Link></li>
                <li><Link className={linkCls} href="/doctors">{t('pub2.nav.doctors')}</Link></li>
                <li><Link className={linkCls} href="/doctors">{t('pub2.nav.lab')}</Link></li>
                <li><Link className={linkCls} href="/pharmacies">{t('pub.foot.pharmacyNetwork')}</Link></li>
                <li><Link className={linkCls} href="/help">{t('pub.foot.helpFaq')}</Link></li>
              </ul>
            </nav>
            <nav aria-label={t('pub.aria.partners')}>
              <h2 className="text-sm font-bold text-sw-lime">✦ {t('pub.foot.partners')}</h2>
              <ul className="mt-3">
                <li><Link className={linkCls} href="/register?role=PHARMACY">{t('pub.foot.register')}</Link></li>
                <li><Link className={linkCls} href="/login">{t('pub.foot.login')}</Link></li>
                <li><Link className={linkCls} href="/accessibility">{t('pub.foot.accessibility')}</Link></li>
                <li><Link className={linkCls} href="/legal/privacy">{t('pub.foot.privacy')}</Link></li>
                <li><Link className={linkCls} href="/legal/terms">{t('pub.foot.terms')}</Link></li>
                <li><Link className={linkCls} href="/legal/refund">{t('pub.foot.refund')}</Link></li>
              </ul>
            </nav>
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-6 text-sm text-white/70">
            <span>{t('pub.foot.made')}</span>
            <span aria-hidden className="text-2xl font-extrabold tracking-tight text-white/25">Swasth.</span>
          </div>
        </footer>
      </div>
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
