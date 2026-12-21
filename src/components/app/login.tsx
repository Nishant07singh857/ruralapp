'use client'
// Login — FemTech/Lunara exact (owner reference): pastel blue-peach
// gradient, translucent glass card, centred wordmark/headline, labels
// above pill inputs, black pill primary, dashed "or" + Google below
// (in EmailOtpLogin/GoogleOption). Clean, zero befaltu. Form first on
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
import { Loader2, Gift, KeyRound, ArrowRight, ShieldCheck, Check, Eye, EyeOff, Mail, Mic, Pill, Search, Store, Truck } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmailOtpLogin } from '@/components/app/auth/email-otp'
import { AuthHeader, AuthFooter, AuthTabs, AuthCardHead, AuthVoiceHint, AuthBackdrop, authInputCls, authPrimaryCls, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'
import { Segmented } from '@/components/design/segmented'
import { friendlyError } from '@/lib/friendly-error'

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
  // Key pending in i18n packs (reported): English fallback, never raw key.
  const loginFailed = () => {
    const v = t('login.failed')
    return v === 'login.failed' ? 'Login failed' : v
  }
  const setSession = useAppStore((s) => s.setSession)
  const setAuthView = useAppStore((s) => s.setAuthView)
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState(DEMO_LOGIN_ENABLED ? 'demo' : '')
  const [loading, setLoading] = React.useState(false)
  const [refCode, setRefCode] = React.useState<string | null>(null)
  // Papa 2026-12-13: mobile-number login removed. Email OTP/Google primary, password secondary.
  const [mode, setMode] = React.useState<'otp' | 'email'>('otp')
  const [showPw, setShowPw] = React.useState(false)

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
      toast.error(friendlyError(err, loginFailed()))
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
      toast.error(friendlyError(err, loginFailed()))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="femtech-auth relative flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthBackdrop />
      <AuthHeader />
      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-start gap-4 px-3 py-4 pb-36 min-[400px]:px-4 sm:py-8 lg:flex-row lg:items-center lg:justify-center lg:gap-10 md:pb-28">
        {/* Login card — first on mobile, right on desktop. */}
        <section
          className="auth-card order-1 auth-glass w-full max-w-md self-center rounded-sheet border border-white/90 bg-white/75 p-4 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl min-[400px]:p-6 sm:p-6 lg:order-2"
          aria-label={t('login.title')}
        >
          <AuthTabs active="login" />
          <AuthCardHead title={t('login.title')} subtitle={t('auth2.sub')} />

          {/* Mode segmented control — both ways visible, big targets. */}
          <div className="mb-5">
            <Segmented
              options={[
                { value: 'otp', label: t('auth.mode.code') },
                { value: 'email', label: t('auth.mode.password') },
              ]}
              value={mode}
              ariaLabel={t('login.title')}
              onChange={(v) => setMode(v as 'otp' | 'email')}
            />
          </div>

          {refCode && (
            <div className="mb-4 flex items-start gap-3 rounded-3xl border border-sw-olive/25 bg-sw-mint/70 px-4 py-3.5 text-base leading-relaxed text-sw-ink">
              <Gift className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              <div>
                You were referred with code <span className="font-mono font-semibold">{refCode}</span>. {t('ref.note')}
              </div>
            </div>
          )}

          {mode === 'otp' ? (
            <EmailOtpLogin onDone={(session) => setSession(session)} />
          ) : (
            <form onSubmit={doLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-sm font-extrabold text-sw-forest">{t('login.email')}</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
                  <Input id="email" type="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required className={`${authInputCls} ps-11`} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-sm font-extrabold text-sw-forest">{t('login.password')}</Label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
                  <Input id="password" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={DEMO_LOGIN_ENABLED ? 'demo' : '••••••••'} autoComplete="current-password" className={`${authInputCls} ps-11 pe-14`} />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
                    className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                  >
                    {showPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
                  </button>
                </div>
                {DEMO_LOGIN_ENABLED && <p className="text-base leading-relaxed text-sw-muted">{t('login.password.hint')}</p>}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setAuthView('forgot')} className="inline-flex min-h-12 items-center gap-1.5 rounded-full px-2 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                  <KeyRound className="h-4 w-4" aria-hidden /> {t('auth.forgot.link')}
                </button>
              </div>
              <button type="submit" disabled={loading} className={authPrimaryCls}>
                {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {t('login.submit')}
              </button>
            </form>
          )}

          {DEMO_LOGIN_ENABLED && (
            <div className="mt-5">
              <div className="mb-2 text-sm font-semibold uppercase tracking-wide text-sw-muted">{t('login.demo')}</div>
              <div className="grid grid-cols-1 gap-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <button key={a.email} type="button" disabled={loading} onClick={() => quickLogin(a.email)} className="pressable flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-full bg-white/80 px-4 py-2 text-left text-base outline-none transition duration-200 ease-out hover:bg-white focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60">
                    <span>{a.label}</span>
                    <span className="text-base leading-relaxed text-sw-muted">{a.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Partner apply — one quiet line, same card. Partners fill
              the homepage partner form; login opens after approval. */}
          <div className="mt-5 border-t border-dashed border-sw-ink/25 pt-4">
            <Link href="/partner-apply" className="group pressable flex min-h-12 items-center justify-between gap-3 rounded-full bg-white/80 py-2 pe-2 ps-5 outline-none transition duration-200 ease-out hover:bg-white focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              <span className="min-w-0">
                <span className="block text-base font-bold leading-tight text-sw-ink">{t('login.register.t')}</span>
                <span className="block text-base leading-snug text-sw-muted">{t('reg.home.d')}</span>
              </span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sw-ink text-white transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5">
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
          <p className="mt-5 text-3xl font-bold leading-[1.15] tracking-[-0.02em] text-sw-ink">{t('login.hero.title')}</p>
          <p className="mt-3 text-base leading-relaxed text-sw-muted">{t('login.hero.sub')}</p>
          <ul className="mt-5 space-y-2.5 text-base font-medium text-sw-ink">
            {[t('pub.trust.licence'), t('pub.trust.rx'), t('pub.trust.voice')].map((x) => (
              <li key={x} className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/80">
                  <Check className="h-4 w-4 text-sw-olive" />
                </span>
                {x.replace(/^✓\s*/, '')}
              </li>
            ))}
          </ul>
          <div className="mt-6 rounded-sheet border border-white/80 bg-white/70 p-5 shadow-[0_28px_56px_-36px_rgba(11,61,42,0.65)] backdrop-blur-xl">
            <p className="flex items-center justify-between gap-3">
              <span className="text-base font-extrabold tracking-[-0.01em] text-sw-forest">{t('pub6.hero.cardTitle')}</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sw-forest text-sw-lime"><Pill className="h-5 w-5" /></span>
            </p>
            <p className="mt-3.5 flex min-h-12 items-center gap-2.5 rounded-full border border-sw-hairline bg-white px-4 text-sm font-semibold text-sw-muted">
              <Search className="h-[18px] w-[18px] shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t('pub2.hero.searchPh')}</span>
              <Mic className="h-[18px] w-[18px] shrink-0 text-sw-olive" />
            </p>
            <ol className="mt-2">
              {[
                { icon: Truck, label: t('pub6.hero.sentChip') },
                { icon: Store, label: t('pub6.hero.replyChip') },
              ].map((r) => (
                <li key={r.label} className="flex items-center gap-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest"><r.icon className="h-[18px] w-[18px]" /></span>
                  <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-sw-ink">{r.label}</span>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest"><Check className="h-3.5 w-3.5" /></span>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </main>
      <AuthFooter />
    </div>
  )
}
