'use client'
// Partner apply form (/partner-apply, owner rule 2026-12-21) —
// FemTech/Lunara exact: pastel gradient + glass card, centred
// headline, labels above pill inputs, black pill primary. Pharmacy /
// Doctor / Lab / Delivery / ASHA fill this form (linked from the
// homepage partner section) and wait in pending verification —
// account activates only after admin approval, then they log in on
// the one universal login screen (enforced by
// /auth/register-request: active=false + PENDING). Patients never
// come here: /register is patient-only.
// Voice toggle stays in the top header (AuthHeader); no language selector;
// form first on mobile (order-1, pb-36 mic clearance), quiet panel
// beside it on desktop (lg:order-1 / card lg:order-2). Logic intact.
import * as React from 'react'
import Link from 'next/link'
import { Pill, Stethoscope, FlaskConical, Truck, HeartPulse, ShieldCheck, Loader2, Volume2, ArrowRight, Check, Eye, EyeOff } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter, AuthCardHead, AuthVoiceHint, AuthBackdrop, PasswordStrength, SuccessMark, authPrimaryCls, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'
import { Timeline } from '@/components/design/timeline'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { speak } from '@/lib/voice/speech'
import { friendlyError } from '@/lib/friendly-error'

const ROLES = [
  { id: 'PHARMACY', icon: Pill, key: 'reg.role.pharmacy', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'DOCTOR', icon: Stethoscope, key: 'reg.role.doctor', hue: 'bg-white text-sw-forest' },
  { id: 'LAB', icon: FlaskConical, key: 'reg.role.lab', hue: 'bg-sw-sage text-sw-forest' },
  { id: 'DELIVERY', icon: Truck, key: 'reg.role.delivery', hue: 'bg-white text-sw-forest' },
  { id: 'ASHA', icon: HeartPulse, key: 'reg.role.asha', hue: 'bg-sw-mint text-sw-forest' },
] as const
type RoleId = (typeof ROLES)[number]['id']

const INPUT_CLS = 'min-h-12 w-full rounded-full border border-sw-hairline bg-white px-5 py-2.5 text-base text-sw-ink outline-none transition duration-200 ease-out placeholder:text-sw-muted hover:border-sw-olive/40 focus:border-sw-olive focus:shadow-[0_0_0_4px_rgba(90,122,74,0.18),0_14px_28px_-20px_rgba(11,61,42,0.55)]'

const AUTOCOMPLETE: Record<string, string> = {
  name: 'name', phone: 'tel', email: 'email', password: 'new-password',
  orgName: 'organization', address: 'street-address', city: 'address-level2', village: 'address-level2', pincode: 'postal-code',
}
const INPUT_MODE: Record<string, React.HTMLAttributes<HTMLInputElement>['inputMode']> = {
  phone: 'tel', pincode: 'numeric', email: 'email',
}

// Module-level (NOT defined inside the screen): an inner component type is
// recreated every render, remounting inputs and dropping focus per keystroke.
function Field({ k, label, type = 'text', required = false, value, onChange, hint, min, showLabel, hideLabel }: {
  k: string; label: string; type?: string; required?: boolean; value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; hint?: string; min?: string
  showLabel?: string; hideLabel?: string
}) {
  const [show, setShow] = React.useState(false)
  const isPassword = type === 'password'
  return (
    <label className="block text-sm font-bold text-sw-ink">{label}
      {required ? <span aria-hidden className="text-sw-olive"> *</span> : null}
      <span className="relative mt-1.5 block">
        <input
          className={`${INPUT_CLS} font-normal ${isPassword ? 'pe-14' : ''}`}
          type={isPassword && show ? 'text' : type}
          required={required}
          value={value}
          onChange={onChange}
          autoComplete={AUTOCOMPLETE[k] ?? 'off'}
          inputMode={INPUT_MODE[k]}
          min={min}
        />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? hideLabel : showLabel}
            className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
          </button>
        ) : null}
      </span>
      {isPassword ? <PasswordStrength password={value} /> : null}
      {hint && <span className="mt-2 block text-sm font-normal leading-relaxed text-sw-muted">{hint}</span>}
    </label>
  )
}

export function RegisterRequestScreen() {
  const t = useT()
  const lang = useAppStore((s) => s.lang) as string
  const [role, setRole] = React.useState<RoleId>('PHARMACY')
  const [done, setDone] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [f, setF] = React.useState<Record<string, string>>({})
  React.useEffect(() => {
    const r = new URLSearchParams(window.location.search).get('role')?.toUpperCase()
    if (ROLES.some((x) => x.id === r)) setRole(r as RoleId)
  }, [])
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }))
  const field = (k: string, label: string, opts: { type?: string; required?: boolean; hint?: string; min?: string } = {}) => (
    <Field key={k} k={k} label={label} type={opts.type} required={opts.required} hint={opts.hint} min={opts.min} value={f[k] || ''} onChange={set(k)} showLabel={t('pubv2.showPassword')} hideLabel={t('pubv2.hidePassword')} />
  )
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    // Licence evidence is required for pharmacy/doctor/lab (server
    // fails closed without number+future expiry+document); delivery
    // and ASHA have no licence and must not send stale/empty fields.
    const payload: Record<string, string> = { role, ...f }
    if (role === 'DELIVERY' || role === 'ASHA') { delete payload.licenceNumber; delete payload.licenceExpiryDate; delete payload.licenceDocumentUrl }
    // ASHA works her own village: send it as village AND city so the
    // admin queue and older city-based views both show where she is.
    if (role === 'ASHA') { payload.village = (f.village || '').trim(); payload.city = payload.village }
    try { await api.post('/auth/register-request', payload); setDone(true) }
    catch (err: any) { toast.error(friendlyError(err, t('panel.failed'))) } finally { setLoading(false) }
  }
  const steps = t('reg.steps').split('·').map((s) => s.trim()).filter(Boolean)

  return (
    <div className="femtech-auth relative flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthBackdrop />
      <AuthHeader />
      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-start gap-4 px-3 py-4 pb-36 min-[400px]:px-4 sm:py-8 lg:flex-row lg:items-start lg:justify-center lg:gap-10 md:pb-28">
        {/* Apply card — first on mobile, right on desktop. */}
        <section
          className="auth-card order-1 auth-glass w-full max-w-2xl self-center rounded-sheet border border-white/90 bg-white/75 p-4 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl min-[400px]:p-6 sm:p-6 lg:order-2"
          aria-label={t('reg.title')}
        >
          {done ? (
            <div className="py-4 text-center sm:py-6">
              <SuccessMark />
              <h1 className="sw-home-title mt-4 text-2xl font-bold tracking-[-0.02em] text-sw-ink">{t('reg.done.t')}</h1>
              <p className="mx-auto mt-2.5 max-w-md text-base leading-relaxed text-sw-muted">{t('reg.done.d')}</p>
              <div className="mx-auto mt-6 max-w-md rounded-sheet bg-white/70 p-5 text-start sm:p-6">
                <p className="text-sm font-extrabold uppercase tracking-[0.14em] text-sw-olive">✦ {t('auth6.reg.next')}</p>
                <div className="mt-4">
                  <Timeline steps={steps.map((label, i) => ({ label: label.replace(/^\d+\.\s*/, ''), state: i === 0 ? 'done' : i === 1 ? 'current' : 'todo' }))} />
                </div>
              </div>
              <Link href="/login" className="pressable mt-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-ink px-8 py-3 text-base font-bold text-white shadow-[0_20px_36px_-20px_rgba(18,33,26,0.75)] outline-none transition duration-200 ease-out hover:-translate-y-px focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">{t('reg.login')} <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden /></Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <AuthCardHead title={t('reg.title')} subtitle={t('reg.sub')} />
              <div className="-mt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => speak(t('reg.guide'), lang)}
                  className="pressable flex min-h-12 items-center gap-1.5 rounded-full bg-white/80 px-4 text-base font-semibold text-sw-forest shadow-[0_12px_24px_-18px_rgba(11,61,42,0.6)] outline-none transition duration-200 ease-out hover:bg-white focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                >
                  <Volume2 className="h-5 w-5 shrink-0" aria-hidden /> {t('reg.listenGuide')}
                </button>
              </div>

              {/* Pending-verification flow: connected stepper. */}
              <ol className="relative flex flex-col gap-3 rounded-sheet bg-white/70 px-5 py-4 min-[560px]:flex-row min-[560px]:items-start min-[560px]:gap-0">
                {steps.map((stepLabel, i) => (
                  <li key={stepLabel} className="relative flex min-w-0 flex-1 items-center gap-2.5 min-[560px]:flex-col min-[560px]:px-2 min-[560px]:text-center">
                    {i > 0 ? <span aria-hidden className="absolute -top-3 start-[13px] h-3 w-px bg-sw-olive/40 min-[560px]:-start-1/2 min-[560px]:top-[13px] min-[560px]:h-px min-[560px]:w-full" /> : null}
                    <span className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${i === 0 ? 'bg-sw-forest text-sw-lime' : 'bg-sw-lime text-sw-forest'}`} aria-hidden>{i + 1}</span>
                    <span className="text-sm font-semibold leading-snug text-sw-ink">{stepLabel.replace(/^\d+\.\s*/, '')}</span>
                  </li>
                ))}
              </ol>

              <div className="grid grid-cols-2 gap-2.5 min-[420px]:grid-cols-3" role="group" aria-label={t('reg.roleAria')}>
                {ROLES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRole(r.id)}
                    aria-pressed={role === r.id}
                    className={`pressable relative flex min-h-20 flex-col items-center justify-center gap-2 rounded-sheet px-2 py-3 text-base font-bold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${role === r.id ? '-translate-y-0.5 bg-white text-sw-ink shadow-[0_20px_36px_-24px_rgba(11,61,42,0.65)] ring-2 ring-sw-ink' : 'bg-white/60 text-sw-muted hover:-translate-y-0.5 hover:bg-white hover:text-sw-ink'}`}
                  >
                    {role === r.id && <span className="absolute end-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-sw-forest text-sw-lime" aria-hidden><Check className="h-3.5 w-3.5" /></span>}
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full ${r.hue}`}>
                      <r.icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="leading-tight">{t(r.key)}</span>
                  </button>
                ))}
                {/* Sixth cell: the pending-verification promise. */}
                <div className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-sheet border border-dashed border-sw-olive/60 bg-white/40 px-2 py-3 text-center text-base font-bold text-sw-forest">
                  <ShieldCheck className="h-6 w-6 text-sw-olive" aria-hidden />
                  <span className="leading-tight">{t('reg.verifyTile')}</span>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {field('name', t('reg.name'), { required: true })}
                {field('phone', t('reg.phone'), { type: 'tel' })}
                {field('email', t('reg.email'), { required: true, type: 'email' })}
                {field('password', t('reg.password'), { required: true, type: 'password' })}
                {(role === 'PHARMACY' || role === 'LAB') && field('orgName', t('reg.org'), { required: true })}
                {role === 'DOCTOR' && <>{field('specialty', t('reg.specialty'))}{field('qualification', t('reg.qualification'))}</>}
                {(role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && field('licenceNumber', t('reg.licence'), { required: true })}
                {(role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && field('licenceExpiryDate', t('reg.licenceExpiry'), { required: true, type: 'date', min: new Date().toISOString().slice(0, 10) })}
                {(role === 'PHARMACY' || role === 'DOCTOR' || role === 'LAB') && field('licenceDocumentUrl', t('reg.licenceDocument'), { required: true, type: 'url', hint: t('reg.licenceDocumentHint') })}
                {role === 'DELIVERY' && field('vehicleType', t('reg.vehicle'))}
                {role === 'ASHA' ? field('village', t('reg.village'), { required: true }) : field('city', t('reg.city'))}
                {field('pincode', t('reg.pincode'))}
              </div>
              {(role === 'PHARMACY' || role === 'LAB') && field('address', t('reg.address'))}
              <button disabled={loading} className={authPrimaryCls}>
                {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {loading ? t('reg.sending') : t('reg.submit')}
              </button>
              <p className="text-center text-base text-sw-muted">
                {t('reg.have')} <Link href="/login" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline underline-offset-4">{t('reg.login')}</Link>
              </p>
            </form>
          )}

          {/* Patients register on /register — one quiet line. */}
          <p className="mt-5 border-t border-dashed border-sw-ink/25 pt-4 text-center text-base leading-relaxed text-sw-muted">
            <strong className="text-sw-ink">{t('reg.patient')}</strong> {t('reg.patient.d')}{' '}
            <Link href="/register" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline underline-offset-4">{t('login.createAccount')} →</Link>
          </p>
          <AuthVoiceHint hint={t('auth.voiceHint')} />
        </section>

        {/* Desktop-only quiet panel (form stays first on mobile). */}
        <aside className="order-2 hidden max-w-md pt-10 lg:order-1 lg:block" aria-hidden>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-4 py-2 text-sm font-bold text-sw-forest">
            <ShieldCheck className="h-4 w-4" /> {t('reg.verifyTile')}
          </p>
          <p className="mt-5 text-3xl font-medium leading-[1.2] tracking-tight text-sw-ink">{t('reg.home.t')}</p>
          <p className="mt-3 text-base leading-relaxed text-sw-muted">{t('reg.home.d')}</p>
          <ul className="mt-5 space-y-2.5 text-base font-medium text-sw-ink">
            {[t('pub.trust.licence'), t('pub.trust.rx'), t('pub.trust.voice')].map((x) => (
              <li key={x} className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/80">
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
