'use client'
// Shared chrome for /login + /register — FemTech/Lunara exact (owner
// reference): no app bar, just the clean wordmark and the language /
// voice toggles floating over the pastel gradient, one Login |
// Register pill switch inside the glass card, one slim footer line.
// No-overlap: the floating AuthLanguageBar stays suppressed on these
// routes (language-picker.tsx) so toggles never double up; exactly one
// TopToggles per auth screen lives here.
import Link from 'next/link'
import { Mic, Phone } from 'lucide-react'
import { TopToggles } from '@/components/app/common/top-toggles'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'

/** Pastel blue-peach gradient (FemTech reference). Hex is unavoidable
 *  here — this palette is deliberately outside the sw-* token system. */
export const AUTH_GRADIENT =
  'linear-gradient(165deg, #bcd8f5 0%, #dfe9f7 34%, #f7e3d3 72%, #f9d9c4 100%)'

export function AuthHeader() {
  const t = useT()
  return (
    <header className="relative z-10 pt-safe">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex min-h-12 min-w-0 items-center" aria-label={t('pub.aria.home')}>
          <Wordmark label={t('app.name')} size="md" tone="dark" />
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
      className={`pressable flex min-h-12 flex-1 items-center justify-center rounded-full px-3 text-center text-base font-bold leading-tight transition ${
        isActive ? 'bg-sw-ink text-white' : 'text-sw-muted hover:text-sw-ink'
      }`}
    >
      {label}
    </Link>
  )
  return (
    <nav
      aria-label={`${t('login.submit')} / ${t('auth.tab.apply')}`}
      className="mb-6 flex gap-1 rounded-full bg-white/70 p-1"
    >
      {tab('/login', t('login.submit'), active === 'login')}
      {tab('/register', t('auth.tab.apply'), active === 'register')}
    </nav>
  )
}

/** Centred wordmark + headline + grey subtitle (FemTech card head). */
export function AuthCardHead({ title, subtitle }: { title: string; subtitle: string }) {
  const t = useT()
  return (
    <div className="mb-6 text-center">
      <Wordmark label={t('app.name')} size="md" tone="dark" />
      <h1 className="mt-4 text-[1.9rem] font-semibold leading-[1.25] tracking-tight text-sw-ink">{title}</h1>
      <p className="mx-auto mt-2 max-w-md text-base leading-relaxed text-sw-muted">{subtitle}</p>
    </div>
  )
}

/** Voice guidance line — present on both auth screens. */
export function AuthVoiceHint({ hint }: { hint: string }) {
  return (
    <p className="mt-6 flex items-start justify-center gap-2 text-center text-sm leading-relaxed text-sw-muted">
      <Mic className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{hint}</span>
    </p>
  )
}

export function AuthFooter() {
  const t = useT()
  return (
    <footer className="relative z-10 mt-auto">
      {/* Right padding on mobile keeps the 112 link clear of the
          floating voice mic docked bottom-right. */}
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pe-20 text-sm text-sw-muted sm:px-6 sm:pe-6 md:pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <span>
          {t('footer.made')} · <span className="font-medium text-sw-ink">Swasth Network</span> · {new Date().getFullYear()}
        </span>
        <a href="tel:112" className="inline-flex min-h-12 items-center gap-1.5 font-bold text-sw-forest">
          <Phone className="h-4 w-4" aria-hidden />112 · {t('pub.foot.emergency')}
        </a>
      </div>
    </footer>
  )
}
