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
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Mail, MapPin, Phone, ShieldCheck, User } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter, AuthTabs, AuthCardHead, AuthVoiceHint, AuthBackdrop, PasswordStrength, authInputCls, authPrimaryCls, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'

export function PatientRegisterScreen() {
  const t = useT()
  const lang = useAppStore((s) => s.lang) as string
  const setSession = useAppStore((s) => s.setSession)
  const [f, setF] = React.useState({ name: '', phone: '', email: '', password: '', city: '', pincode: '' })
  const [showPw, setShowPw] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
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
      setSession(res.session)
    } catch (err: any) {
      toast.error(friendlyError(err, t('panel.failed')))
    } finally {
      setLoading(false)
    }
  }

  const field = (
    k: keyof typeof f,
    label: string,
    opts: { type?: string; icon: typeof User; autoComplete: string; inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']; required?: boolean; minLength?: number; maxLength?: number },
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`patreg-${k}`} className="text-sm font-extrabold text-sw-forest">
        {label}
        {opts.required ? <span aria-hidden className="text-sw-olive"> *</span> : <span className="font-semibold text-sw-muted"> ({t('common.optional')})</span>}
      </Label>
      <div className="relative">
        <opts.icon className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
        <Input
          id={`patreg-${k}`}
          type={k === 'password' && showPw ? 'text' : (opts.type ?? 'text')}
          value={f[k]}
          onChange={set(k)}
          autoComplete={opts.autoComplete}
          inputMode={opts.inputMode}
          required={opts.required}
          minLength={opts.minLength}
          maxLength={opts.maxLength}
          className={`${authInputCls} ps-11 ${k === 'password' ? 'pe-14' : ''}`}
        />
        {k === 'password' && (
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
            className="pressable absolute end-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {showPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
          </button>
        )}
      </div>
      {k === 'password' && <PasswordStrength password={f.password} />}
    </div>
  )

  return (
    <div className="femtech-auth relative flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthBackdrop />
      <AuthHeader />
      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-start gap-4 px-3 py-4 pb-36 min-[400px]:px-4 sm:py-8 lg:flex-row lg:items-center lg:justify-center lg:gap-10 md:pb-28">
        <section
          className="auth-card order-1 auth-glass w-full max-w-md self-center rounded-sheet border border-white/90 bg-white/75 p-4 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl min-[400px]:p-6 sm:p-6 lg:order-2"
          aria-label={t('patreg.title')}
        >
          <AuthTabs active="register" />
          <AuthCardHead title={t('patreg.title')} subtitle={t('patreg.sub')} />
          <form onSubmit={submit} className="space-y-4">
            {field('name', t('reg.name'), { icon: User, autoComplete: 'name', required: true })}
            {field('phone', t('patreg.phone'), { icon: Phone, autoComplete: 'tel', inputMode: 'tel', type: 'tel', required: true })}
            {field('email', t('reg.email'), { icon: Mail, autoComplete: 'email', inputMode: 'email', type: 'email', required: true })}
            {field('password', t('reg.password'), { icon: KeyRound, autoComplete: 'new-password', type: 'password', required: true, minLength: 8 })}
            <div className="grid gap-4 sm:grid-cols-2">
              {field('city', t('reg.city'), { icon: MapPin, autoComplete: 'address-level2' })}
              {field('pincode', t('reg.pincode'), { icon: MapPin, autoComplete: 'postal-code', inputMode: 'numeric', maxLength: 6 })}
            </div>
            <button type="submit" disabled={loading} className={authPrimaryCls}>
              {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
              {t('patreg.submit')}
            </button>
          </form>
          <p className="mt-4 text-center text-base text-sw-muted">
            {t('reg.have')}{' '}
            <Link href="/login" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline underline-offset-4">{t('reg.login')}</Link>
          </p>

          {/* Partner line — small, below: partners apply from the
              homepage partner form, login after admin approval. */}
          <div className="mt-2 border-t border-dashed border-sw-ink/25 pt-4">
            <Link href="/partner-apply" className="group pressable flex min-h-12 items-center justify-between gap-3 rounded-full bg-white/80 py-2 pe-2 ps-5 outline-none transition duration-200 ease-out hover:bg-white focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              <span className="min-w-0">
                <span className="block text-base font-bold leading-tight text-sw-ink">{t('login.register.t')}</span>
                <span className="block text-sm leading-snug text-sw-muted">{t('patreg.partner.d')}</span>
              </span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sw-ink text-white transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5">
                <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </span>
            </Link>
          </div>
          <AuthVoiceHint hint={t('auth.voiceHint')} />
          <p className="mt-3 text-center text-sm text-sw-muted">{t('auth2.legal')}</p>
        </section>

        {/* Desktop-only quiet panel (form stays first on mobile). */}
        <aside className="order-2 hidden max-w-md lg:order-1 lg:block" aria-hidden>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-4 py-2 text-sm font-bold text-sw-forest">
            <ShieldCheck className="h-4 w-4" /> {t('login.hero.badge')}
          </p>
          <p className="mt-5 text-3xl font-bold leading-[1.15] tracking-[-0.02em] text-sw-ink">{t('login.hero.title')}</p>
          <p className="mt-3 text-base leading-relaxed text-sw-muted">{t('login.hero.sub')}</p>
        </aside>
      </main>
      <AuthFooter />
    </div>
  )
}
