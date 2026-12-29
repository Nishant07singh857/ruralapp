'use client'
// /register = PATIENTS ONLY (owner rule 2026-12-21). Name, phone,
// email, password (+strength), city/PIN optional -> POST
// /api/v1/auth/register (existing patient API, returns a session) ->
// straight into the patient panel. Partners never register here:
// pharmacy/doctor/lab/delivery/ASHA apply from the homepage partner
// form (/partner-apply) and log in only after admin approval — one
// quiet line below the form says so. FemTech/Lunara clean, proper
// 48px sizes, fits 320px with zero overlap.
import * as React from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Eye, EyeOff, KeyRound, Loader2, Mail, MapPin, Phone, User } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter, AuthTabs, AuthCardHead, AuthBackdrop, AuthLegalLine, AuthSidePanel, useAuthTitle, authCardCls, authMainCls, PasswordStrength, authInputCls, authPrimaryCls, authPageCls } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'
import { GoogleOption } from '@/components/app/auth/google-option'
import { isPasswordPolicyOk } from '@/lib/password-policy'

export function PatientRegisterScreen({ googleClientId }: { googleClientId?: string | null } = {}) {
  const t = useT()
  const lang = useAppStore((s) => s.lang) as string
  const setSession = useAppStore((s) => s.setSession)
  const [f, setF] = React.useState({ name: '', phone: '', email: '', password: '', city: '', pincode: '' })
  const [showPw, setShowPw] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  useAuthTitle(t('auth.tab.apply'))
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF((prev) => ({ ...prev, [k]: e.target.value }))
    setErrors((prev) => (prev[k] ? { ...prev, [k]: '' } : prev))
  }
  // Inline validation on blur too — not only after a failed submit.
  const validateField = (k: keyof typeof f, value: string): string => {
    if (k === 'name') return value.trim() ? '' : t('auth.fieldRequired')
    if (k === 'phone') return /^(\+91[\s-]?)?[6-9]\d{9}$/.test(value.trim().replace(/[\s-]/g, '')) ? '' : t('auth.phoneInvalid')
    if (k === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? '' : t('login.emailInvalid')
    if (k === 'password') return isPasswordPolicyOk(value) ? '' : t('auth.pwRule')
    if (k === 'pincode') return !value.trim() || /^[1-9]\d{5}$/.test(value.trim()) ? '' : t('auth.pinInvalid')
    return ''
  }

  const [consented, setConsented] = React.useState(false)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    const next: Record<string, string> = {}
    if (!f.name.trim()) next.name = t('auth.fieldRequired')
    if (!/^(\+91[\s-]?)?[6-9]\d{9}$/.test(f.phone.trim().replace(/[\s-]/g, ''))) next.phone = t('auth.phoneInvalid')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) next.email = t('login.emailInvalid')
    if (!isPasswordPolicyOk(f.password)) next.password = t('auth.pwRule')
    if (f.pincode.trim() && !/^[1-9]\d{5}$/.test(f.pincode.trim())) next.pincode = t('auth.pinInvalid')
    if (!consented) {
      const v = t('reg.declarationRequired')
      next.consent = v === 'reg.declarationRequired' ? 'Please confirm to continue.' : v
    }
    setErrors(next)
    if (Object.keys(next).length > 0) {
      const first = Object.keys(next)[0]
      document.getElementById(first === 'consent' ? 'patreg-consent' : `patreg-${first}`)?.focus()
      return
    }
    setFormError(null)
    setLoading(true)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/register', {
        name: f.name.trim(),
        phone: f.phone.trim(),
        email: f.email.trim().toLowerCase(),
        password: f.password,
        ...(f.city.trim() ? { city: f.city.trim() } : {}),
        ...(f.pincode.trim() ? { pincode: f.pincode.trim() } : {}),
        preferredLanguage: lang,
      })
      toast.success(t('otp.welcome', { name: res.user?.name || f.name.trim() }))
      setSession({ ...res.session, preferredLanguage: res.user?.preferredLanguage })
    } catch (err: any) {
      // Inline + persistent, not toast-only (audit A-10).
      setFormError(friendlyError(err, t('panel.failed')))
    } finally {
      setLoading(false)
    }
  }

  const field = (
    k: keyof typeof f,
    label: string,
    opts: { type?: string; icon: typeof User; autoComplete: string; inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string },
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`patreg-${k}`} className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-bold text-sw-forest">
        {label}
        {opts.required ? <span aria-hidden className="text-sw-olive"> *</span> : <span className="text-xs font-semibold text-sw-muted">({t('common.optional')})</span>}
      </Label>
      <div className="relative">
        <opts.icon className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
        <Input
          id={`patreg-${k}`}
          type={k === 'password' && showPw ? 'text' : (opts.type ?? 'text')}
          value={f[k]}
          onChange={set(k)}
          onBlur={(e) => { const msg = validateField(k, e.target.value); if (msg) setErrors((prev) => ({ ...prev, [k]: msg })) }}
          placeholder={opts.placeholder}
          autoComplete={opts.autoComplete}
          inputMode={opts.inputMode}
          required={opts.required}
          aria-invalid={errors[k] ? true : undefined}
          aria-describedby={[errors[k] ? `patreg-${k}-error` : null, k === 'password' ? 'patreg-password-rule' : null].filter(Boolean).join(' ') || undefined}
          minLength={opts.minLength}
          maxLength={opts.maxLength}
          className={`${authInputCls} ps-11 ${k === 'password' ? 'pe-14' : ''}`}
        />
        {k === 'password' && (
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
            title={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
            className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {showPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
          </button>
        )}
      </div>
      {k === 'password' && <p id="patreg-password-rule" className="text-sm text-sw-muted">{t('auth.pwRule')}</p>}
      {k === 'password' && <PasswordStrength password={f.password} />}
      {errors[k] ? <p id={`patreg-${k}-error`} role="alert" className="text-base font-semibold text-destructive">{errors[k]}</p> : null}
    </div>
  )

  return (
    <div className={authPageCls}>
      <AuthBackdrop />
      <AuthHeader />
      <main id="main-content" tabIndex={-1} className={`${authMainCls} outline-none`}>
        <section
          className={`order-1 lg:order-2 ${authCardCls}`}
          aria-label={t('patreg.title')}
        >
          <AuthTabs active="register" />
          <AuthCardHead title={t('patreg.title')} subtitle={t('patreg.sub')} />
          <form onSubmit={submit} noValidate className="space-y-2.5">
            {field('name', t('reg.name'), { icon: User, autoComplete: 'name', required: true, placeholder: t('auth.ph.name') })}
            {field('phone', t('patreg.phone'), { icon: Phone, autoComplete: 'tel', inputMode: 'tel', type: 'tel', required: true, placeholder: t('auth.ph.phone') })}
            {field('email', t('reg.email'), { icon: Mail, autoComplete: 'email', inputMode: 'email', type: 'email', required: true, placeholder: 'you@example.com' })}
            {field('password', t('reg.password'), { icon: KeyRound, autoComplete: 'new-password', type: 'password', required: true, minLength: 8 })}
            {/* Stacked on phones: two columns squeezed labels out of
                alignment and truncated placeholders (re-audit). */}
            <div className="grid grid-cols-1 gap-3 min-[520px]:grid-cols-2">
              {field('city', t('patreg.city'), { icon: MapPin, autoComplete: 'address-level2', placeholder: t('auth.ph.city') })}
              {field('pincode', t('reg.pincode'), { icon: MapPin, autoComplete: 'postal-code', inputMode: 'numeric', maxLength: 6, placeholder: t('auth.ph.pincode') })}
            </div>
            {/* Explicit consent (report §4): unchecked by default,
                terms/privacy linked in the legal line below. */}
            <div>
              <label htmlFor="patreg-consent" className="flex min-h-12 cursor-pointer items-start gap-3 rounded-sheet border border-sw-hairline bg-white/60 p-3.5 text-sm leading-relaxed text-sw-ink dark:bg-white/5">
                <input
                  id="patreg-consent"
                  type="checkbox"
                  checked={consented}
                  onChange={(e) => { setConsented(e.target.checked); setErrors((prev) => ({ ...prev, consent: '' })) }}
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? 'patreg-consent-error' : undefined}
                  className="mt-0.5 h-6 w-6 shrink-0 accent-sw-forest"
                />
                <span>
                  {(() => { const v = t('patreg.consent'); return v === 'patreg.consent' ? 'I agree to the Terms of Service and Privacy Policy linked below, and confirm I am registering for myself or my family.' : v })()}
                </span>
              </label>
              {errors.consent ? <p id="patreg-consent-error" role="alert" className="mt-1.5 text-base font-semibold text-destructive">{errors.consent}</p> : null}
            </div>
            {formError ? <p role="alert" className="rounded-3xl border border-destructive/30 bg-white/90 p-4 dark:bg-[#0d2f2a] text-base font-semibold leading-relaxed text-destructive">{formError}</p> : null}
            <button type="submit" disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
              {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
              {t('patreg.submit')}
            </button>
          </form>
          <div className="mt-4">
            <GoogleOption initialClientId={googleClientId} lang={lang} onDone={(session) => setSession(session)} labels={{ google: t('uni.google'), googleSoon: t('auth2.googleSoon'), googleSoonNote: t('auth2.googleSoonNote'), or: t('auth2.or'), retry: t('common.retry'), checkFailed: t('common.error') }} />
          </div>
          <p className="mt-2 text-center text-sm text-sw-muted">
            {t('patreg.have')}{' '}
            <Link href="/login" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline underline-offset-4">{t('reg.login')}</Link>
          </p>

          <p className="mt-2 text-center text-sm text-sw-muted">
            {t('auth.partnerHint')}{' '}
            <Link href="/partner-apply" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline underline-offset-4">{t('auth.partnerApply')}</Link>
          </p>
          <AuthLegalLine />
        </section>

        <AuthSidePanel variant="register" />
      </main>
      <AuthFooter />
    </div>
  )
}
