'use client'
// Shared chrome for /login + /register: flat premium background
// (panel audit 2026-12-24 — pastel gradient/circles read as an AI
// tell), solid card, centred headline. Language selector pill sits
// in the header (audit P0: choose Hindi before login, not only in
// Profile after); on phones the Help link yields its space to it.
import * as React from 'react'
import Link from 'next/link'
import { Check, Moon, ShieldCheck, Sun } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Wordmark } from '@/components/design/wordmark'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { BetaNotice } from '@/components/app/common/beta-notice'
import { LargeTextToggle } from '@/components/design/large-text-toggle'
import { useRegisterServiceWorker } from '@/lib/offline/register-sw'
import { useTheme } from '@/components/app/theme-provider'
import { usePathname } from 'next/navigation'
import { supportContact } from '@/lib/legal-entity'

/** Pastel blue-peach gradient (FemTech reference). Hex is unavoidable
 *  here — this palette is deliberately outside the sw-* token system. */
/** Flat premium background (panel audit: pastel gradient + circles
 *  read as an AI tell): solid ivory in light, solid night green in
 *  dark, solid card — no gradient, no orbs, no glass blur. */
export const authPageCls = 'relative flex min-h-dvh flex-col bg-[var(--sw-cream)] text-sw-ink dark:bg-background'

/** Rounded-rect input (14px) with a soft focus glow.
 *  Border is --input (≥3:1 vs ivory/white, WCAG 1.4.11), not the
 *  decorative hairline (~1.3:1) — audit A-12. */
export const authInputCls =
  'h-12 min-w-0 rounded-[0.75rem] border border-input bg-white px-4 dark:bg-[#0d2f2a] dark:text-[var(--sw-cream)] text-base shadow-none transition duration-200 ease-out placeholder:font-normal placeholder:text-sw-muted/65 hover:border-sw-olive focus-visible:border-sw-olive focus-visible:shadow-[0_0_0_4px_rgba(138,100,20,0.18),0_14px_28px_-20px_rgba(11,59,54,0.55)] focus-visible:ring-0'

/** Black pill primary with lift + press feedback. */
export const authPrimaryCls =
  'pressable flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-sw-ink px-6 text-base font-bold text-white shadow-[0_20px_36px_-20px_rgba(16,32,27,0.75)] outline-none transition duration-200 ease-out hover:-translate-y-px hover:shadow-[0_24px_40px_-20px_rgba(16,32,27,0.8)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 active:scale-[0.98] disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none'

/** One proper card size for every auth screen (big-company santulan:
 *  ~416px card, 20-28px padding; partner form uses the wide variant). */
export const authCardCls =
  'auth-card w-full max-w-[24rem] self-center rounded-sheet border border-sw-hairline bg-[#fffdf7] p-4 min-[360px]:p-5 dark:border-white/15 dark:bg-[#0d2f2a] shadow-[0_24px_60px_-32px_rgba(16,32,27,0.35)] sm:p-6'
export const authCardWideCls =
  'auth-card w-full max-w-[33rem] self-center rounded-sheet border border-sw-hairline bg-[#fffdf7] p-4 min-[360px]:p-5 dark:border-white/15 dark:bg-[#0d2f2a] shadow-[0_24px_60px_-32px_rgba(16,32,27,0.35)] sm:p-6'
/** Centred column on phone/tablet, card + quiet panel on laptop. */
export const authMainCls =
  'relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-start gap-4 px-4 py-4 pb-6 sm:px-6 sm:py-6 lg:flex-row lg:items-stretch lg:justify-center lg:gap-10 lg:pb-10 lg:pt-10'

/** Flat background needs no backdrop layer; kept as a no-op so
 *  screens keep one chrome API. */
export function AuthBackdrop() {
  return null
}

export function AuthHeader() {
  useRegisterServiceWorker()
  const t = useT()
  const theme = useAppStore((s) => s.theme)
  const { toggleTheme } = useTheme()
  const pathname = usePathname()
  return (
    <header className="relative z-30 pt-safe">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-1 sm:px-6 sm:py-2.5">
        <Link href="/" prefetch={false} className="flex min-h-11 min-w-0 items-center rounded-full sm:min-h-12 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50" aria-label={t('pub.aria.home')}>
          <Wordmark label={t('app.name')} size="md" tone="dark" />
        </Link>
        <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <LanguageMenu align="center" className="[&>button]:min-h-11 sm:[&>button]:min-h-12" />
          <Link href="/help" prefetch={false} className="pressable inline-flex min-h-11 items-center whitespace-nowrap rounded-[0.75rem] px-2.5 text-sm font-bold text-sw-forest outline-none transition hover:bg-white/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:min-h-12 sm:px-3">
            {t('pub.nav.help')}
          </Link>
          {pathname !== '/login' ? (
            <Link href="/login" prefetch={false} className="pressable hidden min-h-11 items-center rounded-[0.75rem] px-3 text-sm font-bold text-sw-forest outline-none transition hover:bg-white/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-[560px]:inline-flex sm:min-h-12">
              {t('pub.nav.login')}
            </Link>
          ) : null}
          <LargeTextToggle label={t('a11y.largeText')} className="h-11 w-11 bg-white/70 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 sm:h-12 sm:w-12" />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t('pubv2.toggleTheme')}
            aria-pressed={theme === 'dark'}
            className="pressable flex h-11 w-11 items-center justify-center rounded-full border border-input bg-white/70 sm:h-12 sm:w-12 text-sw-forest outline-none transition hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
          </button>
        </div>
      </div>
      <BetaNotice />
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
      className={`pressable -mb-px flex min-h-12 flex-1 items-center justify-center whitespace-nowrap border-b-[3px] px-2 text-center text-sm font-bold leading-none tracking-tight outline-none transition duration-300 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-[400px]:px-3 min-[400px]:text-base ${
        isActive
          ? 'border-sw-ink text-sw-ink dark:border-sw-lime dark:text-sw-cream'
          : 'border-transparent text-sw-muted hover:text-sw-ink dark:hover:text-sw-cream'
      }`}
    >
      {label}
    </Link>
  )
  return (
    <nav
      aria-label={`${t('login.submit')} / ${t('auth.tab.apply')}`}
      className="mb-4 flex gap-1 border-b border-sw-hairline"
    >
      {tab('/login', t('login.submit'), active === 'login')}
      {tab('/register', t('auth.tab.apply'), active === 'register')}
    </nav>
  )
}

/** Centred wordmark + headline + grey subtitle (FemTech card head). */
export function AuthCardHead({ title, subtitle }: { title: string; subtitle: React.ReactNode }) {
  return (
    <div className="mb-3 text-center">
      {/* No second wordmark: the header already carries the brand;
          repeating it pushed the form below the fold on phones. */}
      <h1 className="sw-home-title text-[1.375rem] font-semibold leading-[1.2] tracking-[-0.015em] text-sw-ink sm:text-2xl">{title}</h1>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-sw-muted">{subtitle}</p>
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
      <ul className="mb-1.5 space-y-0.5 text-sm leading-relaxed" aria-hidden>
        {[
          { ok: password.length >= 8, label: t('auth6.pw.rule8') },
          { ok: /[A-Za-z]/.test(password) && /\d/.test(password), label: t('auth6.pw.ruleMix') },
        ].map((r) => (
          <li key={r.label} className={`flex items-center gap-1.5 font-semibold ${r.ok ? 'text-sw-olive' : 'text-sw-muted'}`}>
            <Check className={`h-4 w-4 shrink-0 ${r.ok ? '' : 'opacity-30'}`} /> {r.label}
          </li>
        ))}
      </ul>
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
    <span className="relative mx-auto flex h-16 w-16 items-center justify-center" aria-hidden>
      <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-sw-ink text-white shadow-[0_16px_32px_-16px_rgba(16,32,27,0.8)] motion-safe:animate-[slide-up-fade_0.3s_ease-out]">
        <Check className="h-6 w-6" />
      </span>
    </span>
  )
}

/** Terms + Privacy, actually linked (audit: "agree to our terms" was
 *  plain text). Real public legal pages, opened in place so a
 *  half-filled form is never lost; 48px targets, visible focus. */
export function AuthLegalLine({ className = '' }: { className?: string }) {
  const t = useT()
  const linkCls =
    'inline-flex min-h-12 items-center whitespace-nowrap rounded-full font-bold text-sw-forest underline underline-offset-4 outline-none transition hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'
  return (
    <p className={`text-balance text-center text-sm leading-relaxed text-sw-muted ${className}`}>
      {t('auth2.legalAgree')}{' '}
      <Link href="/legal/terms" prefetch={false} target="_blank" rel="noopener noreferrer" className={linkCls}>
        {t('auth2.terms')}
      </Link>{' '}
      {t('auth2.legalAnd')}{' '}
      <span className="whitespace-nowrap">
        <Link href="/legal/privacy" prefetch={false} target="_blank" rel="noopener noreferrer" className={linkCls}>
          {t('auth2.privacy')}
        </Link>
        {t('auth2.legalSuffix')}
      </span>
    </p>
  )
}

/** In-app auth navigation is pushState (store setAuthView), so the
 *  route metadata title never updates — /login -> forgot kept the
 *  "Login" tab title (live audit). Each auth screen sets its own. */
export function useAuthTitle(title: string) {
  React.useEffect(() => {
    document.title = `${title} | Swasth`
  }, [title])
}

/** Desktop side panel — content varies by screen purpose (fix
 *  round 4: the identical rail on all five auth screens read as a
 *  template). Login keeps the medicine journey; register lists what
 *  the account opens; forgot/reset carry their own guidance; partner
 *  shows verification, NOT the steps (the card already lists them —
 *  showing both duplicated them on one screen). Trust claims: two
 *  max, login only. */
export function AuthSidePanel({
  variant = 'login',
  title,
  sub,
}: {
  variant?: 'login' | 'register' | 'forgot' | 'reset' | 'partner'
  title?: string
  sub?: string
}) {
  const t = useT()
  const content = {
    login: {
      badge: t('login.hero.badge'),
      title: t('login.hero.title'),
      sub: t('login.hero.sub'),
      points: [t('pub.trust.licence'), t('pub.trust.rx')],
      steps: [
        t('pub.step1.t').replace(/^\d+\.\s*/, ''),
        t('pub.step2.t').replace(/^\d+\.\s*/, ''),
        t('pub2.step3.t'),
      ],
    },
    register: {
      // Badge/title must not repeat the card subtitle (patreg.sub) —
      // fix round 5: rail and card said the same line twice. Steps are
      // the PATIENT path (patreg.steps: fill, create, log in) — round 6
      // shipped the partner reg.steps here ("We verify / Admin
      // approves"), which is wrong for patients (re-audit 6).
      badge: t('auth.tab.apply'),
      title: t('auth6.rail.register.title'),
      sub: t('login.hero.sub'),
      points: [t('pub.trust.licence'), t('pub.trust.rx')],
      steps: t('patreg.steps').split('·').map((s) => s.trim().replace(/^\d+\.\s*/, '')).filter(Boolean),
    },
    forgot: {
      badge: t('auth.forgot.title'),
      title: t('auth6.rail.forgot.title'),
      sub: t('auth6.forgot.again'),
      points: [] as string[],
      steps: [t('auth.forgot.email'), t('auth.forgot.submit'), t('auth.reset.title')],
    },
    reset: {
      badge: t('auth.reset.title'),
      title: t('auth6.rail.reset.title'),
      sub: t('auth.reset.tokenHint'),
      points: [t('auth6.pw.rule8'), t('auth6.pw.ruleMix'), t('auth6.pw.ruleDiff'), t('auth6.pw.ruleMatch')],
      steps: [] as string[],
    },
    partner: {
      badge: t('pub2.partner.eyebrow'),
      title: t('auth6.rail.partner.title'),
      // Verify claim stated ONCE on this screen (re-audit 6): the
      // card's reg.steps process line. Rail title/sub and the card
      // subtitle are the join invitation, not repeats of it.
      sub: t('pub2.partner.d'),
      points: [] as string[],
      steps: [] as string[],
    },
  }[variant]
  // Rail fill without overshoot (re-audit 7): steps group together
  // (centred, fixed gaps — the old justify-evenly spread three steps
  // across the full card height with cavernous gaps), a useful note
  // sits under them and help pins to the bottom. Partner is the
  // exception: its form is ~2x the rail, so stretching made a tall
  // near-empty column — that rail is sticky/self-start with role
  // descriptions filling it instead.
  const note = {
    login: t('pub2.hero.searchNote'),
    register: t('pub2.hero.searchNote'),
    forgot: t('auth.reset.tokenHint'),
    reset: t('auth6.forgot.again'),
    partner: t('reg.licenceDocumentHint'),
  }[variant]
  return (
    <aside className={`order-2 hidden w-full max-w-md rounded-sheet border border-sw-hairline bg-white/60 p-7 dark:bg-white/5 lg:order-1 lg:flex lg:min-h-[32rem] lg:flex-col ${variant === 'partner' ? 'lg:sticky lg:top-24 lg:self-start' : 'lg:self-stretch'}`}>
      <p className="flex items-center gap-2 text-sm font-bold text-sw-forest">
        <ShieldCheck className="h-5 w-5 text-sw-olive" aria-hidden /> {content.badge}
      </p>
      <p className="sw-display mt-4 text-[1.75rem] font-semibold leading-[1.18] tracking-[-0.015em] text-sw-ink">{title ?? content.title}</p>
      <p className="mt-3 text-base leading-relaxed text-sw-muted">{sub ?? content.sub}</p>
      {content.points.length > 0 ? (
        <ul className="mt-5 space-y-2.5 text-base font-medium text-sw-ink">
          {content.points.map((x) => (
            <li key={x} className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/80 dark:bg-white/10">
                <Check className="h-4 w-4 text-sw-olive" aria-hidden />
              </span>
              <span className="min-w-0 leading-relaxed">{x.replace(/^✓\s*/, '')}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {content.steps.length > 0 ? (
        <ol className="mt-7 space-y-4 border-t border-sw-hairline pt-6 lg:flex lg:flex-1 lg:flex-col lg:justify-center lg:gap-9 lg:space-y-0">
          {content.steps.map((label, i) => (
            <li key={label} className="flex items-center gap-3 text-base font-semibold text-sw-ink">
              <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sm font-bold text-sw-lime">{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      ) : null}
      {variant === 'partner' ? (
        <ul className="mt-7 divide-y divide-sw-hairline border-t border-sw-hairline" aria-label={t('pub2.partner.eyebrow')}>
          {([
            ['reg.role.pharmacy', 'pub6.partner.med.d'],
            ['reg.role.doctor', 'pub6.partner.doc.d'],
            ['reg.role.lab', 'pub6.partner.lab.d'],
            ['reg.role.delivery', 'pub6.partner.del.d'],
            ['reg.role.asha', 'pub6.partner.asha.d'],
          ] as const).map(([role, desc]) => (
            <li key={role} className="py-3">
              <span className="block text-base font-bold text-sw-ink">{t(role)}</span>
              <span className="mt-0.5 block text-sm leading-relaxed text-sw-muted">{t(desc)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-7 rounded-card bg-sw-mint/70 px-5 py-4 text-base leading-relaxed text-sw-forest dark:bg-white/5 dark:text-sw-cream">
        {note}
      </p>
      <div className="mt-auto border-t border-sw-hairline pt-5 lg:pt-6">
        <p className="text-base font-bold text-sw-ink">{t('pub6.help.still')}</p>
        <p className="mt-1 text-base leading-relaxed text-sw-muted">{t('pub6.help.stillD')}</p>
        <p className="mt-2">
          <Link href="/help" prefetch={false} className="pressable inline-flex min-h-12 items-center rounded-full font-bold text-sw-forest underline underline-offset-4 outline-none transition hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.foot.helpFaq')}
          </Link>
        </p>
      </div>
    </aside>
  )
}

export function AuthFooter() {
  const t = useT()
  const support = supportContact()
  const linkCls =
    'pressable inline-flex min-h-12 items-center whitespace-nowrap rounded-full px-2 font-semibold text-sw-forest underline underline-offset-4 outline-none transition hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'
  return (
    <footer className="relative z-10 mt-auto">
      {/* Same destinations as the public footer (report §4: auth
          header/footer differed on every page) + emergency 112 and
          the honest public-support state. Bottom padding keeps the
          footer clear of the floating voice mic. */}
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm text-sw-muted sm:px-6">
        <Link href="/help" prefetch={false} className={linkCls}>{t('pub.nav.help')}</Link>
        <Link href="/legal/terms" prefetch={false} className={linkCls}>{t('pub.foot.terms')}</Link>
        <Link href="/legal/privacy" prefetch={false} className={linkCls}>{t('pub.foot.privacy')}</Link>
        <a href="tel:112" className={linkCls}>{t('pub.doc.em.t')}: 112</a>
        {support.email ? (
          <a href={`mailto:${support.email}`} className={`${linkCls} break-all`}>{support.email}</a>
        ) : null}
        {support.phone ? (
          <a href={`tel:${support.phoneHref}`} className={linkCls}>{support.phone}</a>
        ) : null}
        <span className="w-full text-center">
          © {new Date().getFullYear()} Swasth · {t('footer.made')}
          {support.published ? null : <> · {t('pub6.contact.noPublic')}</>}
        </span>
      </div>
    </footer>
  )
}
