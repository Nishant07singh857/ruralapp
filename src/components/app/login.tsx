'use client'
// Login — premium rebuild (v4 identity). No-overlap rules:
//  * single header control row via AuthHeader (floating language pill
//    suppressed on /login — see language-picker AuthLanguageBar);
//  * card FIRST on mobile so the Listen-guide button sits in the top
//    fold, clear of the floating voice mic docked bottom-right;
//  * main/footer carry bottom clearance so every control can scroll
//    fully clear of the mic FAB (pb-36 mobile).
import * as React from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Loader2, HeartPulse, Stethoscope, Pill, ShieldCheck, Mail, Lock, Store, Gift, KeyRound, Mic, Phone } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmailOtpLogin } from '@/components/app/auth/email-otp'
import { AuthHeader, AuthFooter } from '@/components/app/auth/auth-chrome'

// Demo quick-logins are opt-in only (local/demo builds). Default off so
// production never exposes demo accounts or a prefilled demo password.
const DEMO_LOGIN_ENABLED = process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN === 'true'

const DEMO_ACCOUNTS = !DEMO_LOGIN_ENABLED ? [] : [
  { role: 'PATIENT', email: 'rahul@example.com', label: 'Patient — Rahul Sharma' },
  { role: 'PHARMACY_ADMIN', email: 'pharmacy@carewell.in', label: 'Pharmacy — Carewell Pharmacy' },
  { role: 'DOCTOR', email: 'doctor@mehraclinic.in', label: 'Doctor — Dr. Priya Mehra' },
  { role: 'DELIVERY_PARTNER', email: 'delivery@swasth.in', label: 'Delivery — Rajesh Kumar' },
  { role: 'ADMIN', email: 'admin@swasth.in', label: 'Admin — Platform admin' },
]

const ROLE_LINKS = [
  ['PHARMACY', 'reg.role.pharmacy'],
  ['DOCTOR', 'reg.role.doctor'],
  ['LAB', 'reg.role.lab'],
  ['DELIVERY', 'reg.role.delivery'],
] as const

export function LoginScreen() {
  const t = useT()
  const setSession = useAppStore((s) => s.setSession)
  const setView = useAppStore((s) => s.setView)
  const setAuthView = useAppStore((s) => s.setAuthView)
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState(DEMO_LOGIN_ENABLED ? 'demo' : '')
  const [loading, setLoading] = React.useState(false)
  const [refCode, setRefCode] = React.useState<string | null>(null)
  // Papa 2026-12-13: mobile-number login removed. Email OTP/Google primary, password secondary.
  const [mode, setMode] = React.useState<'otp' | 'email'>('otp')

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const ref = new URL(window.location.href).searchParams.get('ref')
    if (ref) setRefCode(ref.toUpperCase())
  }, [])

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) return
    setLoading(true)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/login', { email, password })
      setSession(res.session)
      toast.success(`Welcome, ${res.user.name}`)
    } catch (err: any) {
      toast.error(err?.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  const quickLogin = async (e: string) => {
    if (!DEMO_LOGIN_ENABLED) return
    setEmail(e)
    setPassword('demo')
    setLoading(true)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/login', { email: e, password: 'demo' })
      setSession(res.session)
      toast.success(`Welcome, ${res.user.name}`)
    } catch (err: any) {
      toast.error(err?.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  const refBanner = refCode ? (
    <div className="mb-4 flex items-start gap-2 rounded-2xl border border-border bg-secondary px-3 py-2.5 text-xs text-success">
      <Gift className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>
        You were referred with code <span className="font-mono font-semibold">{refCode}</span>. {t('ref.note')}
      </div>
    </div>
  ) : null

  return (
    <div className="clevaro-auth flex min-h-dvh flex-col">
      <AuthHeader />
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-4 px-4 py-3 pb-36 sm:gap-6 sm:py-10 md:pb-28 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10 lg:py-14">
        {/* Login card — first on mobile (Listen button in top fold,
            clear of the mic FAB), right column on desktop. */}
        <section className="auth-card order-1 p-4 sm:p-8 lg:order-2" aria-label={t('login.title')}>
          <div className="mb-3 flex items-start gap-3 sm:mb-5 sm:gap-3.5">
            <span className="arch flex h-12 w-12 shrink-0 sm:h-16 sm:w-16 items-center justify-center bg-primary text-primary-foreground shadow-[0_16px_30px_-12px_rgb(14_107_79/0.75)]">
              <HeartPulse className="h-6 w-6 sm:h-8 sm:w-8" aria-hidden />
            </span>
            <div className="min-w-0 pt-1">
              <h1 className="display-serif text-2xl font-bold leading-tight sm:text-3xl">{t('login.title')}</h1>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground sm:mt-1 sm:text-sm sm:leading-relaxed">{t('login.subtitle')}</p>
            </div>
          </div>

          {/* Mode segmented control — both ways visible, big targets. */}
          <div className="mb-3 grid grid-cols-2 gap-1 sm:mb-5 rounded-full border border-border bg-muted/60 p-1" role="group" aria-label={t('login.title')}>
            {([['otp', 'auth.mode.code'], ['email', 'auth.mode.password']] as const).map(([m, k]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-12 rounded-full px-3 text-sm font-bold transition sm:text-base ${mode === m ? 'bg-primary text-primary-foreground shadow-[0_10px_20px_-10px_rgb(14_107_79/0.8)]' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {t(k)}
              </button>
            ))}
          </div>

          {refBanner}
          {mode === 'otp' ? (
            <EmailOtpLogin onDone={(session) => setSession(session)} />
          ) : (
            <form onSubmit={doLogin} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="flex items-center gap-1.5 text-base"><Mail className="h-4 w-4" aria-hidden /> {t('login.email')}</Label>
                <Input id="email" type="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required className="h-14 rounded-2xl text-lg" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password" className="flex items-center gap-1.5 text-base"><Lock className="h-4 w-4" aria-hidden /> {t('login.password')}</Label>
                <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={DEMO_LOGIN_ENABLED ? 'demo' : '••••••••'} autoComplete="current-password" className="h-14 rounded-2xl text-lg" />
                {DEMO_LOGIN_ENABLED && <p className="text-xs text-muted-foreground">{t('login.password.hint')}</p>}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setAuthView('forgot')} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline">
                  <KeyRound className="h-4 w-4" aria-hidden /> {t('auth.forgot.link')}
                </button>
              </div>
              <Button type="submit" className="h-14 w-full rounded-2xl text-lg font-bold" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />}
                {t('login.submit')}
              </Button>
            </form>
          )}

          {DEMO_LOGIN_ENABLED && (
            <div className="mt-6">
              <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{t('login.demo')}</div>
              <div className="grid grid-cols-1 gap-1.5">
                {DEMO_ACCOUNTS.map((a) => (
                  <button key={a.email} type="button" disabled={loading} onClick={() => quickLogin(a.email)} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-xl border border-border/60 bg-background px-3 py-2 text-left text-sm transition hover:bg-accent disabled:opacity-60">
                    <span>{a.label}</span>
                    <span className="text-xs text-muted-foreground">{a.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-border/60 pt-5">
            <button type="button" onClick={() => setView('pharmacy-register')} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-primary/40 bg-primary/5 px-3 py-2.5 font-semibold text-primary transition hover:bg-primary/10">
              <Store className="h-5 w-5 shrink-0" aria-hidden />
              {t('phreg.registerPharmacy')}
            </button>
            <p className="mt-2 text-center text-sm text-muted-foreground">{t('phreg.registerHint')}</p>
          </div>

          {/* Voice hint — tells the user what the floating mic does;
              the card's bottom clearance keeps it clear of the FAB. */}
          <p className="mt-5 flex items-start gap-2.5 rounded-2xl bg-secondary px-4 py-3 text-sm leading-relaxed text-muted-foreground">
            <Mic className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <span>{t('auth.voiceHint')}</span>
          </p>
        </section>

        {/* Hero panel — canopy + sun arc, below card on mobile. */}
        <section className="canopy sun-arc order-2 overflow-hidden rounded-[2rem] p-6 shadow-[var(--shadow-float)] sm:p-9 lg:order-1 lg:sticky lg:top-32">
          <div className="relative z-10">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f2c14e] px-3 py-1.5 text-xs font-bold text-[#0c3b4c]">
              <ShieldCheck className="h-4 w-4" aria-hidden /> {t('login.hero.badge')}
            </span>
            <h2 className="display-serif mt-4 text-3xl font-bold leading-tight sm:text-4xl">{t('login.hero.title')}</h2>
            <p className="mt-3 leading-relaxed text-[#cfe0d6] sm:text-lg">{t('login.hero.sub')}</p>
            <ul className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Feature icon={Pill} hue="bg-[#0e7c6b]" title={t('login.f1.t')} desc={t('login.f1.d')} />
              <Feature icon={Stethoscope} hue="bg-[#b5502a]" title={t('login.f2.t')} desc={t('login.f2.d')} />
              <Feature icon={ShieldCheck} hue="bg-[#1d5c8a]" title={t('login.f3.t')} desc={t('login.f3.d')} />
              <Feature icon={HeartPulse} hue="bg-[#178a7a]" title={t('login.f4.t')} desc={t('login.f4.d')} />
            </ul>
            <div className="mt-6 flex flex-wrap gap-2">
              <span className="trust-pill text-xs font-semibold text-foreground">{t('pub.trust.licence')}</span>
              <span className="trust-pill text-xs font-semibold text-foreground">{t('pub.trust.rx')}</span>
              <span className="trust-pill text-xs font-semibold text-foreground">{t('pub.trust.voice')}</span>
            </div>
            <a href="tel:112" className="mt-6 flex min-h-14 items-center gap-3 rounded-2xl bg-[#f2c14e] px-4 py-3 font-bold text-[#0a2e3a]">
              <Phone className="h-6 w-6 shrink-0" aria-hidden />
              <span className="text-sm leading-snug sm:text-base">{t('login.emergency')}</span>
            </a>
            <div className="mt-7 border-t border-white/15 pt-6">
              <p className="display-serif text-xl font-bold">{t('login.register.t')}</p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                {ROLE_LINKS.map(([r, k]) => (
                  <Link key={r} href={`/register?role=${r}`} className="inline-flex min-h-12 items-center rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[#0a2e3a] transition hover:bg-[#f2c14e]">
                    {t(k)} →
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
      <AuthFooter />
    </div>
  )
}

function Feature({ icon: Icon, hue, title, desc }: { icon: React.ComponentType<{ className?: string }>; hue: string; title: string; desc: string }) {
  return (
    <li className="tile bg-white/[0.07] p-4">
      <span className={`arch-sm relative z-10 flex h-12 w-12 items-center justify-center text-white ${hue}`}>
        <Icon className="h-6 w-6" />
      </span>
      <div className="relative z-10 mt-3 font-bold leading-tight text-[#faf7f0]">{title}</div>
      <div className="relative z-10 mt-1 text-sm leading-snug text-[#cfe0d6]">{desc}</div>
    </li>
  )
}
