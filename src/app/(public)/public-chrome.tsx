'use client'
// Header/footer via i18n so language toggle changes chrome too.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { HeartPulse, Phone } from 'lucide-react'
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
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background shadow-[0_1px_12px_rgb(74_52_20/0.06)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
        <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label={t('pub.aria.home')}>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><HeartPulse className="h-5 w-5" aria-hidden /></span>
          <span className="leading-tight">
            <span className="block font-semibold tracking-tight">Swasth</span>
            <span className="hidden text-xs text-muted-foreground sm:block">{t('pub.tagline')}</span>
          </span>
        </Link>
        <TopToggles />
        <nav aria-label={t('pub.aria.nav')} className="flex shrink-0 items-center gap-1 sm:gap-2">
          {nav.map((i) => <Link key={i.href} href={i.href} aria-current={pathname === i.href ? 'page' : undefined} className={`hidden rounded-full px-3 py-2 text-sm sm:block ${pathname === i.href ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground/80 hover:bg-muted hover:text-foreground'}`}>{i.label}</Link>)}
          <Link href="/login" className="rounded-full px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10">{t('pub.nav.login')}</Link>
          <Link href="/app" className="rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-parcha hover:bg-primary/90">{t('pub.nav.openApp')}</Link>
        </nav>
      </div>
      <nav aria-label={t('pub.aria.navMobile')} className="flex gap-1 overflow-x-auto px-4 pb-2 sm:hidden">
        {nav.map((i) => <Link key={i.href} href={i.href} className="whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs text-foreground/80">{i.label}</Link>)}
      </nav>
    </header>
  )
}

export function PublicFooter() {
  const t = useT()
  return (
    <footer className="border-t border-border/60 bg-muted/30">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"><HeartPulse className="h-4 w-4" aria-hidden /></span>
            <span className="font-semibold">Swasth</span>
          </div>
          <p className="text-sm text-muted-foreground">{t('pub.foot.desc')}</p>
          <p className="text-sm"><a href="tel:112" className="inline-flex items-center gap-1 font-medium text-destructive hover:underline"><Phone className="h-3.5 w-3.5" aria-hidden /> 112</a> · {t('pub.foot.emergency')}</p>
        </div>
        <nav aria-label={t('pub.aria.services')} className="space-y-2 text-sm">
          <h2 className="font-semibold">{t('pub.foot.services')}</h2>
          <ul className="space-y-1.5 text-muted-foreground">
            <li><Link className="hover:text-foreground hover:underline" href="/medicines">{t('pub.nav.medicines')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/pharmacies">{t('pub.foot.pharmacyNetwork')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/doctors">{t('pub.foot.doctorLab')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/help">{t('pub.foot.helpFaq')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/accessibility">{t('pub.foot.accessibility')}</Link></li>
          </ul>
        </nav>
        <nav aria-label={t('pub.aria.partners')} className="space-y-2 text-sm">
          <h2 className="font-semibold">{t('pub.foot.partners')}</h2>
          <ul className="space-y-1.5 text-muted-foreground">
            <li><Link className="hover:text-foreground hover:underline" href="/register?role=PHARMACY">{t('pub.foot.register')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/login">{t('pub.foot.login')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/privacy">{t('pub.foot.privacy')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/terms">{t('pub.foot.terms')}</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/refund">{t('pub.foot.refund')}</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground">{t('pub.foot.made')}</div>
    </footer>
  )
}
