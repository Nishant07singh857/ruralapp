'use client'
// Login — FemTech/Lunara exact (owner reference): pastel blue-peach
// gradient, translucent glass card, centred wordmark/headline, labels
// above pill inputs, black pill primary, dashed "or" + Google below
// (in EmailOtpLogin/GoogleOption). Clean, zero befaltu. Form first on
// mobile (order-1, pb-36 mic clearance); on desktop a quiet trust
// panel sits beside it (lg:order-1) and the card moves right
// (lg:order-2). Auth logic/hooks/API calls unchanged.
import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Loader2, Gift, KeyRound, Eye, EyeOff, Mail } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmailOtpLogin } from '@/components/app/auth/email-otp'
import { AuthHeader, AuthFooter, AuthTabs, AuthCardHead, AuthBackdrop, AuthLegalLine, AuthSidePanel, useAuthTitle, authCardCls, authMainCls, authInputCls, authPrimaryCls, authPageCls } from '@/components/app/auth/auth-chrome'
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

export function LoginScreen({ googleClientId }: { googleClientId?: string | null } = {}) {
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
  useAuthTitle(t('login.submit'))
  const [showPw, setShowPw] = React.useState(false)

  React.useEffect(() => {
    // A tap on the mode radio before hydration already switched the
    // visible form via CSS; adopt it so subtitle/state agree.
    const checked = document.querySelector<HTMLInputElement>('input[name="login-mode"]:checked')
    if (checked && checked.value !== mode) setMode(checked.value as 'otp' | 'email')
  }, [])

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const ref = new URL(window.location.href).searchParams.get('ref')
    if (ref) setRefCode(ref.toUpperCase())
  }, [])

  // Inline, field-wired errors (audit A-10) — never toast-only.
  const [fieldErrors, setFieldErrors] = React.useState<{ email?: string; password?: string }>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    const next: { email?: string; password?: string } = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = t('login.emailInvalid')
    if (!password) next.password = t('auth.fieldRequired')
    setFieldErrors(next)
    if (next.email || next.password) {
      document.getElementById(next.email ? 'email' : 'password')?.focus()
      return
    }
    setFormError(null)
    setLoading(true)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/login', { email, password })
      setSession({ ...res.session, preferredLanguage: res.user?.preferredLanguage })
      toast.success(t('otp.welcome', { name: res.user.name }))
    } catch (err: any) {
      setFormError(friendlyError(err, loginFailed()))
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
      setSession({ ...res.session, preferredLanguage: res.user?.preferredLanguage })
      toast.success(t('otp.welcome', { name: res.user.name }))
    } catch (err: any) {
      setFormError(friendlyError(err, loginFailed()))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={authPageCls}>
      <AuthBackdrop />
      <AuthHeader />
      <main id="main-content" tabIndex={-1} className={`${authMainCls} outline-none`}>
        {/* Login card — first on mobile, right on desktop. */}
        <section
          className={`group/auth order-1 lg:order-2 ${authCardCls}`}
          aria-label={t('login.title')}
        >
          <AuthTabs active="login" />
          <AuthCardHead
            title={t('login.title')}
            subtitle={
              <>
                <span className="hidden group-has-[#login-mode-otp:checked]/auth:inline">{t('auth2.sub')}</span>
                <span className="hidden group-has-[#login-mode-email:checked]/auth:inline">{t('auth.passwordSub')}</span>
              </>
            }
          />

          {/* Mode switch as native radios + CSS (panel audit: the
              password tab sometimes needed a second tap while React
              hydrated). Radios work before hydration; group-has
              shows the matching form, React state only mirrors it
              for the subtitle. Arrow keys travel natively. */}
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-full border border-sw-hairline bg-sw-sage/70 p-1 dark:bg-white/5" role="radiogroup" aria-label={t('login.title')}>
            <input id="login-mode-otp" name="login-mode" type="radio" value="otp" defaultChecked onChange={() => setMode('otp')} className="peer/otp sr-only" />
            <input id="login-mode-email" name="login-mode" type="radio" value="email" onChange={() => setMode('email')} className="peer/email sr-only" />
            <label htmlFor="login-mode-otp" className="pressable flex min-h-12 cursor-pointer items-center justify-center rounded-full px-2 text-center text-sm font-bold leading-tight text-sw-muted outline-none transition duration-200 ease-out hover:text-sw-ink peer-checked/otp:bg-sw-card peer-checked/otp:text-sw-forest peer-checked/otp:shadow-[0_8px_20px_-12px_rgba(11,59,54,0.5)] dark:peer-checked/otp:bg-sw-lime dark:peer-checked/otp:text-sw-ink! peer-focus-visible/otp:ring-[3px] peer-focus-visible/otp:ring-sw-olive/50 min-[400px]:text-base">
              {t('auth.mode.code')}
            </label>
            <label htmlFor="login-mode-email" className="pressable flex min-h-12 cursor-pointer items-center justify-center rounded-full px-2 text-center text-sm font-bold leading-tight text-sw-muted outline-none transition duration-200 ease-out hover:text-sw-ink peer-checked/email:bg-sw-card peer-checked/email:text-sw-forest peer-checked/email:shadow-[0_8px_20px_-12px_rgba(11,59,54,0.5)] dark:peer-checked/email:bg-sw-lime dark:peer-checked/email:text-sw-ink! peer-focus-visible/email:ring-[3px] peer-focus-visible/email:ring-sw-olive/50 min-[400px]:text-base">
              {t('auth.mode.password')}
            </label>
          </div>

          {refCode && (
            <div className="mb-4 flex items-start gap-3 rounded-sheet border border-sw-olive/25 bg-sw-mint/70 dark:bg-white/10 px-4 py-3.5 text-base leading-relaxed text-sw-ink">
              <Gift className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              <div>
                {t('auth.referred', { code: refCode })} {t('ref.note')}
              </div>
            </div>
          )}

          <div className="hidden group-has-[#login-mode-otp:checked]/auth:block">
            <EmailOtpLogin googleClientId={googleClientId} onDone={(session) => setSession(session)} />
          </div>
          <form onSubmit={doLogin} noValidate className="hidden space-y-3 group-has-[#login-mode-email:checked]/auth:block">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-sm font-bold text-sw-forest">{t('login.email')} <span aria-hidden className="text-sw-olive">*</span></Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
                  <Input id="email" type="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => { setEmail(e.target.value); setFieldErrors((p) => ({ ...p, email: undefined })) }} autoComplete="email" required aria-invalid={fieldErrors.email ? true : undefined} aria-describedby={fieldErrors.email ? 'email-error' : undefined} className={`${authInputCls} ps-11`} />
                </div>
                {fieldErrors.email ? <p id="email-error" role="alert" className="text-base font-semibold text-destructive">{fieldErrors.email}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-sm font-bold text-sw-forest">{t('login.password')} <span aria-hidden className="text-sw-olive">*</span></Label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
                  <Input id="password" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => { setPassword(e.target.value); setFieldErrors((p) => ({ ...p, password: undefined })) }} placeholder={DEMO_LOGIN_ENABLED ? 'demo' : '••••••••'} autoComplete="current-password" required aria-invalid={fieldErrors.password ? true : undefined} aria-describedby={fieldErrors.password ? 'password-error' : undefined} className={`${authInputCls} ps-11 pe-14`} />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
                    title={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
                    className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                  >
                    {showPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
                  </button>
                </div>
                {fieldErrors.password ? <p id="password-error" role="alert" className="text-base font-semibold text-destructive">{fieldErrors.password}</p> : null}
                {DEMO_LOGIN_ENABLED && <p className="text-base leading-relaxed text-sw-muted">{t('login.password.hint')}</p>}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => { try { sessionStorage.setItem('swasth-forgot-email', email.trim()) } catch { /* ignore */ } setAuthView('forgot') }} className="inline-flex min-h-12 items-center gap-1.5 rounded-full px-2 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                  <KeyRound className="h-4 w-4" aria-hidden /> {t('auth.forgot.link')}
                </button>
              </div>
              {formError ? <p role="alert" className="rounded-3xl border border-destructive/30 bg-white/90 p-4 dark:bg-[#0d2f2a] text-base font-semibold leading-relaxed text-destructive">{formError}</p> : null}
              <button type="submit" disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
                {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {t('login.submit')}
              </button>
          </form>

          {DEMO_LOGIN_ENABLED && (
            <div className="mt-5">
              <div className="mb-2 text-sm font-semibold uppercase tracking-wide text-sw-muted">{t('login.demo')}</div>
              <div className="grid grid-cols-1 gap-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <button key={a.email} type="button" disabled={loading} onClick={() => quickLogin(a.email)} className="pressable flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-full bg-white/80 dark:bg-white/10 px-4 py-2 text-start text-base outline-none transition duration-200 ease-out hover:bg-white dark:hover:bg-white/20 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60">
                    <span>{a.label}</span>
                    <span className="text-base leading-relaxed text-sw-muted">{a.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <AuthLegalLine className="mt-1" />
        </section>

        <AuthSidePanel />
      </main>
      <AuthFooter />
    </div>
  )
}
