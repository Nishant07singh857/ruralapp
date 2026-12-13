'use client'
// Header/footer via i18n so language toggle changes chrome too.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FlaskConical, HeartPulse, Home, Mic, Phone, Pill, Store, User } from 'lucide-react'
import { TopToggles } from '@/components/app/common/top-toggles'
import { useT } from '@/components/app/common/use-t'

export function PublicHeader() {
  const t = useT()
  const pathname = usePathname()
  const nav = [
    { href: '/medicines', label: t('pub.nav.medicines') },
    { href: '/pharmacies', label: t('pub.nav.pharmacy') },
    { href: '/doctors', label: t('pub.nav.doctor') },
    { href: '/help', label: t('pub.nav.help') },
  ]
  return (
    <header className="header-blur sticky top-0 z-40 border-b border-border/60 shadow-[0_10px_36px_-18px_rgb(18_36_28/0.35)]">
      <div className="canopy"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-5 gap-y-0.5 px-4 py-1.5 text-xs font-semibold sm:justify-between"><span className="hidden sm:inline">{t('pub.trust.licence')}</span><span className="hidden md:inline">{t('pub.trust.rx')}</span><a href="tel:112" className="inline-flex items-center gap-1 text-[#c6f135]"><Phone className="h-3.5 w-3.5" aria-hidden />112 · {t('pub.foot.emergency')}</a></div></div>
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-2.5 lg:grid-cols-[auto_1fr_auto]">
        <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label={t('pub.aria.home')}>
          <span className="arch-sm flex h-11 w-11 items-center justify-center bg-primary text-primary-foreground shadow-[0_12px_24px_-10px_rgb(14_107_79/0.7)]"><HeartPulse className="h-6 w-6" aria-hidden /></span>
          <span className="leading-tight">
            <span className="display-serif block text-xl font-bold">Swasth</span>
            <span className="hidden text-xs text-muted-foreground sm:block">{t('pub.tagline')}</span>
          </span>
        </Link>
        <div className="order-3 col-span-2 flex justify-between lg:order-none lg:col-span-1 lg:justify-center"><TopToggles /></div>
        <nav aria-label={t('pub.aria.nav')} className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
          {nav.map((i) => <Link key={i.href} href={i.href} aria-current={pathname === i.href ? 'page' : undefined} className={`hidden rounded-full px-3 py-2 text-sm sm:block ${pathname === i.href ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground/80 hover:bg-muted hover:text-foreground'}`}>{i.label}</Link>)}
          <Link href="/login" className="rounded-full px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10">{t('pub.nav.login')}</Link>
          <Link href="/app" className="rounded-full bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-[0_14px_28px_-12px_rgb(14_107_79/0.8)] hover:bg-primary/90">{t('pub.nav.openApp')}</Link>
        </nav>
      </div>

    </header>
  )
}

export function PublicFooter() {
  const t = useT()
  const pathname = usePathname()
  return (
    <>
    <footer className="canopy sun-arc mt-0 overflow-hidden">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"><HeartPulse className="h-4 w-4" aria-hidden /></span>
            <span className="font-semibold">Swasth</span>
          </div>
          <p className="text-sm text-[#cfe0d6]">{t('pub.foot.desc')}</p>
          <p className="text-sm"><a href="tel:112" className="inline-flex items-center gap-1 font-medium text-destructive hover:underline"><Phone className="h-3.5 w-3.5" aria-hidden /> 112</a> · {t('pub.foot.emergency')}</p>
        </div>
        <nav aria-label={t('pub.aria.services')} className="space-y-2 text-sm">
          <h2 className="font-semibold">{t('pub.foot.services')}</h2>
          <ul className="space-y-2.5 text-[#cfe0d6]">
            <li><Link className="hover:text-foreground hover:underline" href="/medicines">{t('pub.nav.medicines')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/pharmacies">{t('pub.foot.pharmacyNetwork')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/doctors">{t('pub.foot.doctorLab')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/help">{t('pub.foot.helpFaq')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/accessibility">{t('pub.foot.accessibility')}</Link></li>
          </ul>
        </nav>
        <nav aria-label={t('pub.aria.partners')} className="space-y-2 text-sm">
          <h2 className="font-semibold">{t('pub.foot.partners')}</h2>
          <ul className="space-y-2.5 text-[#cfe0d6]">
            <li><Link className="hover:text-foreground hover:underline" href="/register?role=PHARMACY">{t('pub.foot.register')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/login">{t('pub.foot.login')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/privacy">{t('pub.foot.privacy')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/terms">{t('pub.foot.terms')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/refund">{t('pub.foot.refund')}</Link></li>
          </ul>
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-4"><p className="footer-word" aria-hidden>Swasth</p></div>
      <div className="border-t border-white/15 py-4 text-center text-xs text-[#b9cec2]">{t('pub.foot.made')}</div>
    </footer>
    <nav aria-label={t('pub.aria.navMobile')} className="bottom-nav">
      <Link href="/" aria-current={pathname === '/' ? 'page' : undefined}><Home className="h-5 w-5" aria-hidden />{t('pub.nav.home')}</Link>
      <Link href="/medicines" aria-current={pathname === '/medicines' ? 'page' : undefined}><Pill className="h-5 w-5" aria-hidden />{t('pub.nav.medicines')}</Link>
      <Link href="/" aria-label={t('toggle.voice')}><span className="mic-fab"><Mic className="h-6 w-6" aria-hidden /></span>{t('toggle.voiceShort')}</Link>
      <Link href="/pharmacies" aria-current={pathname === '/pharmacies' ? 'page' : undefined}><Store className="h-5 w-5" aria-hidden />{t('pub.nav.pharmacy')}</Link>
      <Link href="/login" aria-current={pathname === '/login' ? 'page' : undefined}><User className="h-5 w-5" aria-hidden />{t('pub.nav.login')}</Link>
    </nav>
    </>
  )
}
