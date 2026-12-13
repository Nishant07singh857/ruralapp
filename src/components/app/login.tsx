'use client'
// Login — clean, big-company style: one centered card, only two
// options (Login | Register/Apply tabs + one Apply strip below).
// No hero panel, feature tiles, trust pills or role-link clutter.
// Language + voice toggles stay in the top header (AuthHeader);
// bottom clearance keeps every control clear of the floating mic.
import * as React from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Loader2, HeartPulse, Mail, Lock, Gift, KeyRound, ArrowRight } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmailOtpLogin } from '@/components/app/auth/email-otp'
import { AuthHeader, AuthFooter, AuthTabs } from '@/components/app/auth/auth-chrome'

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
    <div className="clevaro-auth flex min-h-dvh flex-col">
      <AuthHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-start gap-4 px-4 py-5 pb-36 sm:justify-center sm:py-10 md:pb-28">
        {/* Login card — first, and the only card. */}
        <section className="auth-card order-1 p-5 sm:p-8" aria-label={t('login.title')}>
          <AuthTabs active="login" />
          <div className="mb-5 flex items-start gap-3.5">
            <span className="arch flex h-12 w-12 shrink-0 items-center justify-center bg-[#0e7c6b] text-white shadow-[0_16px_30px_-12px_rgb(14_124_107/0.75)] sm:h-14 sm:w-14">
              <HeartPulse className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden />
            </span>
            <div className="min-w-0 pt-0.5">
              <h1 className="display-serif text-2xl font-bold leading-tight sm:text-3xl">{t('login.title')}</h1>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('login.subtitle')}</p>
            </div>
          </div>

          {/* Mode segmented control — both ways visible, big targets. */}
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-full border border-border bg-muted/60 p-1" role="group" aria-label={t('login.title')}>
            {([['otp', 'auth.mode.code'], ['email', 'auth.mode.password']] as const).map(([m, k]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-12 rounded-full px-3 text-sm font-bold transition sm:text-base ${mode === m ? 'bg-[#0e7c6b] text-white shadow-[0_10px_20px_-10px_rgb(14_124_107/0.8)]' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {t(k)}
              </button>
            ))}
          </div>

          {refCode && (
            <div className="mb-4 flex items-start gap-2 rounded-2xl border border-[#f2c14e]/60 bg-[#f2c14e]/15 px-3 py-2.5 text-xs text-foreground">
              <Gift className="mt-0.5 h-4 w-4 shrink-0 text-[#8a5a12]" aria-hidden />
              <div>
                You were referred with code <span className="font-mono font-semibold">{refCode}</span>. {t('ref.note')}
              </div>
            </div>
          )}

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
          {/* Partner Register / Apply — merged into this same card
              (papa: neeche wala alag strip hatao, ek hi card rakho). */}
          <div className="mt-6 border-t border-dashed border-border pt-5">
            <Link
              href="/register"
              className="flex min-h-16 items-center justify-between gap-3 rounded-2xl bg-[#f2c14e]/15 px-4 py-3.5 transition hover:bg-[#f2c14e]/25"
            >
              <span className="min-w-0">
                <span className="display-serif block text-lg font-bold leading-tight text-[#0c3b4c]">{t('login.register.t')}</span>
                <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{t('reg.home.d')}</span>
              </span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f2c14e] text-[#0c3b4c]">
                <ArrowRight className="h-5 w-5" aria-hidden />
              </span>
            </Link>
          </div>
        </section>
      </main>
      <AuthFooter />
    </div>
  )
}
