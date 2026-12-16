'use client'
// Login — FemTech/Lunara exact (owner reference): pastel blue-peach
// gradient, translucent glass card, centred wordmark/headline, labels
// above pill inputs, black pill primary, dashed "or" + Google below
// (in EmailOtpLogin/UnlockOptions). Clean, zero befaltu. Form first on
// mobile (order-1, pb-36 mic clearance); on desktop a quiet trust
// panel sits beside it (lg:order-1) and the card moves right
// (lg:order-2). Auth logic/hooks/API calls unchanged.
import * as React from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Loader2, Gift, KeyRound, ArrowRight, ShieldCheck, Check } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmailOtpLogin } from '@/components/app/auth/email-otp'
import { AuthHeader, AuthFooter, AuthTabs, AuthCardHead, AuthVoiceHint, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'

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

export function LoginScreen() {
  const t = useT()
  const setSession = useAppStore((s) => s.setSession)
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

  return (
    <div className="femtech-auth flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-start gap-4 px-4 py-4 pb-36 sm:py-8 lg:flex-row lg:items-center lg:justify-center lg:gap-10 md:pb-28">
        {/* Login card — first on mobile, right on desktop. */}
        <section
          className="auth-card order-1 auth-glass w-full max-w-md self-center rounded-[2rem] border border-white/90 bg-white/75 p-6 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl sm:p-8 lg:order-2"
          aria-label={t('login.title')}
        >
          <AuthTabs active="login" />
          <AuthCardHead title={t('login.title')} subtitle={t('auth2.sub')} />

          {/* Mode segmented control — both ways visible, big targets. */}
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-full bg-white/70 p-1" role="group" aria-label={t('login.title')}>
            {([['otp', 'auth.mode.code'], ['email', 'auth.mode.password']] as const).map(([m, k]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-12 rounded-full px-3 text-base font-bold transition ${mode === m ? 'bg-sw-ink text-white' : 'text-sw-muted hover:text-sw-ink'}`}
              >
                {t(k)}
              </button>
            ))}
          </div>

          {refCode && (
            <div className="mb-4 flex items-start gap-2 rounded-3xl bg-white/80 px-4 py-3 text-base text-sw-ink">
              <Gift className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              <div>
                You were referred with code <span className="font-mono font-semibold">{refCode}</span>. {t('ref.note')}
              </div>
            </div>
          )}

          {mode === 'otp' ? (
            <EmailOtpLogin onDone={(session) => setSession(session)} />
          ) : (
            <form onSubmit={doLogin} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-base font-extrabold text-sw-forest">{t('login.email')}</Label>
                <Input id="email" type="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required className="h-14 rounded-full border border-sw-hairline bg-white px-6 text-lg shadow-none" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-base font-extrabold text-sw-forest">{t('login.password')}</Label>
                <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={DEMO_LOGIN_ENABLED ? 'demo' : '••••••••'} autoComplete="current-password" className="h-14 rounded-full border border-sw-hairline bg-white px-6 text-lg shadow-none" />
                {DEMO_LOGIN_ENABLED && <p className="text-base leading-relaxed text-sw-muted">{t('login.password.hint')}</p>}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setAuthView('forgot')} className="inline-flex min-h-12 items-center gap-1.5 text-base font-semibold text-sw-forest hover:underline">
                  <KeyRound className="h-4 w-4" aria-hidden /> {t('auth.forgot.link')}
                </button>
              </div>
              <button type="submit" disabled={loading} className="flex min-h-14 w-full items-center justify-center rounded-full bg-sw-ink px-6 text-lg font-bold text-white transition active:scale-[0.98] disabled:opacity-60">
                {loading && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />}
                {t('login.submit')}
              </button>
            </form>
          )}

          {DEMO_LOGIN_ENABLED && (
            <div className="mt-6">
              <div className="mb-2 text-sm font-semibold uppercase tracking-wide text-sw-muted">{t('login.demo')}</div>
              <div className="grid grid-cols-1 gap-1.5">
                {DEMO_ACCOUNTS.map((a) => (
                  <button key={a.email} type="button" disabled={loading} onClick={() => quickLogin(a.email)} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-full bg-white/80 px-4 py-2 text-left text-base transition hover:bg-white disabled:opacity-60">
                    <span>{a.label}</span>
                    <span className="text-base leading-relaxed text-sw-muted">{a.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Partner Register / Apply — one quiet line, same card. */}
          <div className="mt-7 border-t border-dashed border-sw-ink/25 pt-5">
            <Link href="/register" className="flex min-h-14 items-center justify-between gap-3 rounded-full bg-white/80 py-2 pe-2 ps-5 transition hover:bg-white">
              <span className="min-w-0">
                <span className="block text-base font-bold leading-tight text-sw-ink">{t('login.register.t')}</span>
                <span className="block text-base leading-snug text-sw-muted">{t('reg.home.d')}</span>
              </span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-ink text-white">
                <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </span>
            </Link>
          </div>
          <AuthVoiceHint hint={t('auth.voiceHint')} />
          <p className="mt-3 text-center text-base text-sw-muted">{t('auth2.legal')}</p>
        </section>

        {/* Desktop-only quiet panel (form stays first on mobile). */}
        <aside className="order-2 hidden max-w-md lg:order-1 lg:block" aria-hidden>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-4 py-2 text-sm font-bold text-sw-forest">
            <ShieldCheck className="h-4 w-4" /> {t('login.hero.badge')}
          </p>
          <p className="mt-6 text-4xl font-bold leading-[1.12] tracking-[-0.02em] text-sw-ink">{t('login.hero.title')}</p>
          <p className="mt-4 text-lg leading-relaxed text-sw-muted">{t('login.hero.sub')}</p>
          <ul className="mt-6 space-y-3 text-base font-medium text-sw-ink">
            {[t('pub.trust.licence'), t('pub.trust.rx'), t('pub.trust.voice')].map((x) => (
              <li key={x} className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/80">
                  <Check className="h-4 w-4 text-sw-olive" />
                </span>
                {x.replace(/^✓\s*/, '')}
              </li>
            ))}
          </ul>
        </aside>
      </main>
      <AuthFooter />
    </div>
  )
}
