'use client'
// Shared chrome for /login + /register — FemTech/Lunara exact
// (showcase §2): pastel blue-peach gradient, glass card, centred
// wordmark/headline. NO language selector, NO toggles here
// (owner rule 2026-12-16; language lives in Profile/Settings).
// v6 micro-delight kit shared by every auth screen: focus-glow input
// + primary classes, password strength meter, success mark, soft
// backdrop orbs — FemTech structure untouched.
import * as React from 'react'
import Link from 'next/link'
import { Check, Moon, Sun } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'
import { useRegisterServiceWorker } from '@/lib/offline/register-sw'

/** Pastel blue-peach gradient (FemTech reference). Hex is unavoidable
 *  here — this palette is deliberately outside the sw-* token system. */
export const AUTH_GRADIENT =
  'linear-gradient(165deg, #dcebf7 0%, #f3e9dc 52%, #f7dcc8 100%)'
/** Dark-aware page background class (audit Part 1 #2): the fixed pastel
 *  inline gradient left pale text invisible at night. Screens use this
 *  class instead of style={{ background: AUTH_GRADIENT }}. */
export const authPageCls = 'femtech-auth auth-page-bg relative flex min-h-dvh flex-col text-sw-ink'

/** Pill input with a soft focus glow (FemTech pill, warmer focus). */
export const authInputCls =
  'h-[52px] rounded-full border border-sw-hairline bg-white px-5 dark:bg-[#0e3524] dark:text-[#f7f8f1] text-base shadow-none transition duration-200 ease-out placeholder:text-sw-muted hover:border-sw-olive/40 focus-visible:border-sw-olive focus-visible:shadow-[0_0_0_4px_rgba(90,122,74,0.18),0_14px_28px_-20px_rgba(11,61,42,0.55)] focus-visible:ring-0'

/** Black pill primary with lift + press feedback. */
export const authPrimaryCls =
  'pressable flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-sw-ink px-6 text-base font-bold text-white shadow-[0_20px_36px_-20px_rgba(18,33,26,0.75)] outline-none transition duration-200 ease-out hover:-translate-y-px hover:shadow-[0_24px_40px_-20px_rgba(18,33,26,0.8)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 active:scale-[0.98] disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none'

/** One proper card size for every auth screen (big-company santulan:
 *  ~416px card, 20-28px padding; partner form uses the wide variant). */
export const authCardCls =
  'auth-card auth-glass w-full max-w-[26rem] self-center rounded-sheet border border-white/90 bg-white/75 p-5 dark:border-white/15 dark:bg-[#0e3524]/90 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl sm:p-7'
export const authCardWideCls =
  'auth-card auth-glass w-full max-w-xl self-center rounded-sheet border border-white/90 bg-white/75 p-5 dark:border-white/15 dark:bg-[#0e3524]/90 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl sm:p-7'
/** Centred column on phone/tablet, card + quiet panel on laptop. */
export const authMainCls =
  'relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-start gap-4 px-4 py-6 pb-10 sm:px-6 sm:py-10 lg:flex-row lg:items-center lg:justify-center lg:gap-12 lg:pb-16'

/** Soft pastel orbs behind the glass card — pure decoration. */
export function AuthBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <style>{`.auth-page-bg{background:linear-gradient(165deg,#dcebf7 0%,#f3e9dc 52%,#f7dcc8 100%)}.dark .auth-page-bg{background:linear-gradient(165deg,#0a2e20 0%,#0c2419 55%,#10291c 100%)}`}</style>
      <span className="absolute -top-24 start-[8%] h-72 w-72 rounded-full bg-white/45 blur-2xl" />
      <span className="absolute -bottom-32 end-[4%] h-80 w-80 rounded-full bg-sw-lime/35 blur-3xl" style={{ animationDelay: '1.6s' }} />
      <span className="absolute top-[38%] -start-20 h-56 w-56 rounded-full border border-white/60" />
      <span className="absolute top-[30%] -end-16 h-64 w-64 rounded-full border border-white/50" />
    </div>
  )
}

export function AuthHeader() {
  useRegisterServiceWorker()
  const t = useT()
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  return (
    <header className="relative z-10 pt-safe">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href="/" prefetch={false} className="flex min-h-12 min-w-0 items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50" aria-label={t('pub.aria.home')}>
          <Wordmark label={t('app.name')} size="md" tone="dark" />
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          <Link href="/help" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full px-3 text-sm font-bold text-sw-forest outline-none transition hover:bg-white/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.nav.help')}
          </Link>
          <Link href="/login" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full px-3 text-sm font-bold text-sw-forest outline-none transition hover:bg-white/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.nav.login')}
          </Link>
          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={t('pubv2.toggleTheme')}
            aria-pressed={theme === 'dark'}
            className="pressable flex h-12 w-12 items-center justify-center rounded-full border border-sw-hairline bg-white/70 text-sw-forest outline-none transition hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
          </button>
        </div>
      </div>
    </header>
  )
}

/** The only two options on auth screens: Login, or Register / Apply. */
export function AuthTabs({ active }: { active: 'login' | 'register' }) {
  const t = useT()
  // Login | Register — equal halves, never wraps at 320px.
  const tab = (href: string, label: string, isActive: boolean) => (
    <Link
      href={href}
      prefetch={false}
      aria-current={isActive ? 'page' : undefined}
      className={`pressable flex min-h-12 flex-1 items-center justify-center whitespace-nowrap rounded-full px-2 text-center text-sm font-bold leading-none tracking-tight outline-none transition duration-300 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-[400px]:px-3 min-[400px]:text-base ${
        isActive
          ? 'bg-sw-ink text-white shadow-[0_14px_28px_-16px_rgba(18,33,26,0.8)]'
          : 'text-sw-muted hover:bg-white/80 hover:text-sw-ink dark:hover:bg-white/10'
      }`}
    >
      {label}
    </Link>
  )
  return (
    <nav
      aria-label={`${t('login.submit')} / ${t('auth.tab.apply')}`}
      className="mb-5 flex gap-1 rounded-full bg-white/70 p-1 dark:bg-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
    >
      {tab('/login', t('login.submit'), active === 'login')}
      {tab('/register', t('auth.tab.apply'), active === 'register')}
    </nav>
  )
}

/** Centred wordmark + headline + grey subtitle (FemTech card head). */
export function AuthCardHead({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-5 text-center">
      {/* No second wordmark: the header already carries the brand;
          repeating it pushed the form below the fold on phones. */}
      <h1 className="sw-home-title text-2xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-ink sm:text-[1.625rem]">{title}</h1>
      <p className="mx-auto mt-2 max-w-sm text-[0.9375rem] leading-relaxed text-sw-muted">{subtitle}</p>
    </div>
  )
}

/** Password strength: 4 segments + word. Mirrors the server rule
 *  (8+ chars, letter + number) and rewards length/variety beyond it. */
export function passwordScore(pw: string): 0 | 1 | 2 | 3 | 4 {
  if (!pw) return 0
  let score = 0
  if (pw.length >= 8) score++
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) score++
  if (pw.length >= 12) score++
  if (/[^A-Za-z0-9]/.test(pw) || (/[a-z]/.test(pw) && /[A-Z]/.test(pw))) score++
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4
}

export function PasswordStrength({ password }: { password: string }) {
  const t = useT()
  const score = passwordScore(password)
  if (!password) return null
  const label = [t('auth6.pw.weak'), t('auth6.pw.weak'), t('auth6.pw.ok'), t('auth6.pw.good'), t('auth6.pw.strong')][score]
  return (
    <div className="pt-1" role="status" aria-label={`${t('auth6.pw.strength')}: ${label}`}>
      <div className="flex items-center gap-1.5" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`h-2 flex-1 rounded-full transition duration-300 ease-out ${
              i <= score ? (score <= 1 ? 'bg-destructive/70' : score === 2 ? 'bg-sw-olive/60' : 'bg-sw-olive') : 'bg-sw-hairline'
            }`}
          />
        ))}
        <span className="ms-2 shrink-0 text-sm font-bold text-sw-forest">{label}</span>
      </div>
    </div>
  )
}

/** Animated success mark: ring + check, gentle entrance. */
export function SuccessMark() {
  return (
    <span className="relative mx-auto flex h-20 w-20 items-center justify-center" aria-hidden>
      <span className="absolute inset-0 rounded-full border-2 border-sw-olive/30" />
      <span className="absolute inset-2 rounded-full bg-sw-mint" />
      <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-sw-ink text-white shadow-[0_16px_32px_-16px_rgba(18,33,26,0.8)] motion-safe:animate-[slide-up-fade_0.3s_ease-out]">
        <Check className="h-6 w-6" />
      </span>
    </span>
  )
}

export function AuthFooter() {
  const t = useT()
  return (
    <footer className="relative z-10 mt-auto">
      {/* Bottom padding keeps footer clear of the floating voice mic. */}
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm text-sw-muted sm:px-6">
        <span>
          {t('footer.made')} · <span className="font-medium text-sw-ink">Swasth Network</span> · {new Date().getFullYear()}
        </span>
      </div>
    </footer>
  )
}
