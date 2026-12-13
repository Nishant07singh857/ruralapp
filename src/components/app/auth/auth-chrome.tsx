'use client'
// Shared chrome for /login + /register — clean, big-company style:
// ONE slim teal header (brand + language/voice toggles, nothing else),
// ONE Login | Register/Apply tab switch, ONE slim footer. No trust
// strips, hero panels or feature clutter on auth screens.
// No-overlap: brand truncates (min-w-0), toggles keep their own space;
// the floating AuthLanguageBar stays suppressed on these routes
// (language-picker.tsx) so toggles never double up.
import Link from 'next/link'
import { HeartPulse, Phone } from 'lucide-react'
import { TopToggles } from '@/components/app/common/top-toggles'
import { useT } from '@/components/app/common/use-t'

export function AuthHeader() {
  const t = useT()
  return (
    <header className="canopy sticky top-0 z-40 text-white shadow-[0_10px_36px_-18px_rgb(7_39_29/0.6)]">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
        <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label={t('pub.aria.home')}>
          <span className="arch-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#f2c14e] text-[#0c3b4c] sm:h-11 sm:w-11">
            <HeartPulse className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="display-serif block truncate text-lg font-bold sm:text-xl">{t('app.name')}</span>
            <span className="hidden truncate text-xs text-[#cfe0d6] md:block">{t('app.tagline')}</span>
          </span>
        </Link>
        {/* Language (English default) + voice operation — always on top. */}
        <div className="flex min-w-0 shrink-0 justify-end">
          <TopToggles compact />
        </div>
      </div>
    </header>
  )
}

/** The only two options on auth screens: Login, or Register / Apply. */
export function AuthTabs({ active }: { active: 'login' | 'register' }) {
  const t = useT()
  const tab = (href: string, label: string, isActive: boolean) => (
    <Link
      href={href}
      aria-current={isActive ? 'page' : undefined}
      className={`flex min-h-12 flex-1 items-center justify-center rounded-full px-3 text-center text-sm font-bold leading-tight transition sm:text-base ${
        isActive
          ? 'bg-[#0c3b4c] text-white shadow-[0_10px_20px_-10px_rgb(12_59_76/0.8)]'
          : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {label}
    </Link>
  )
  return (
    <nav aria-label={`${t('login.submit')} / ${t('auth.tab.apply')}`} className="mb-5 flex gap-1 rounded-full border border-border bg-muted/60 p-1">
      {tab('/login', t('login.submit'), active === 'login')}
      {tab('/register', t('auth.tab.apply'), active === 'register')}
    </nav>
  )
}

export function AuthFooter() {
  const t = useT()
  return (
    <footer className="canopy mt-auto">
      {/* Right padding on mobile keeps the 112 link clear of the
          floating voice mic docked bottom-right. */}
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 pb-24 pr-20 text-xs text-[#b9cec2] sm:pr-4 md:pb-5">
        <span>
          {t('footer.made')} · <span className="font-medium text-[#faf7f0]">Swasth Network</span> · {new Date().getFullYear()}
        </span>
        <a href="tel:112" className="inline-flex min-h-8 items-center gap-1 font-semibold text-[#f2c14e]">
          <Phone className="h-3.5 w-3.5" aria-hidden />112 · {t('pub.foot.emergency')}
        </a>
      </div>
    </footer>
  )
}
