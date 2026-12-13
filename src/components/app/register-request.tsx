'use client'
// Universal registration request: Pharmacy / Doctor / Lab / Delivery.
// Request -> admin verifies -> account allowed (papa rule).
// Premium rebuild (v4 identity) + no-overlap: single AuthHeader control
// row (floating language pill suppressed on /register), form FIRST on
// mobile, bottom clearance for the floating voice mic, spoken guide.
import * as React from 'react'
import Link from 'next/link'
import { Pill, Stethoscope, FlaskConical, Truck, ShieldCheck, Loader2, CheckCircle2, Volume2, Mic, Phone } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter } from '@/components/app/auth/auth-chrome'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { speak } from '@/lib/voice/speech'

const ROLES = [
  { id: 'PHARMACY', icon: Pill, key: 'reg.role.pharmacy', hue: 'bg-[#0e7c6b]' },
  { id: 'DOCTOR', icon: Stethoscope, key: 'reg.role.doctor', hue: 'bg-[#b5502a]' },
  { id: 'LAB', icon: FlaskConical, key: 'reg.role.lab', hue: 'bg-[#1d5c8a]' },
  { id: 'DELIVERY', icon: Truck, key: 'reg.role.delivery', hue: 'bg-[#178a7a]' },
] as const
type RoleId = (typeof ROLES)[number]['id']

const INPUT_CLS = 'min-h-14 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30'

const AUTOCOMPLETE: Record<string, string> = {
  name: 'name', phone: 'tel', email: 'email', password: 'new-password',
  orgName: 'organization', address: 'street-address', city: 'address-level2', pincode: 'postal-code',
}
const INPUT_MODE: Record<string, React.HTMLAttributes<HTMLInputElement>['inputMode']> = {
  phone: 'tel', pincode: 'numeric', email: 'email',
}

// Module-level (NOT defined inside the screen): an inner component type is
// recreated every render, remounting inputs and dropping focus per keystroke.
function Field({ k, label, type = 'text', required = false, value, onChange }: {
  k: string; label: string; type?: string; required?: boolean; value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <label className="block text-sm font-semibold">{label}
      <input
        className={`${INPUT_CLS} mt-1.5 font-normal`}
        type={type}
        required={required}
        value={value}
        onChange={onChange}
        autoComplete={AUTOCOMPLETE[k] ?? 'off'}
        inputMode={INPUT_MODE[k]}
      />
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
  const field = (k: string, label: string, opts: { type?: string; required?: boolean } = {}) => (
    <Field key={k} k={k} label={label} type={opts.type} required={opts.required} value={f[k] || ''} onChange={set(k)} />
  )
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setLoading(true)
    try { await api.post('/auth/register-request', { role, ...f }); setDone(true) }
    catch (err: any) { toast.error(err?.message || t('panel.failed')) } finally { setLoading(false) }
  }
  const steps = t('reg.steps').split('·').map((s) => s.trim()).filter(Boolean)

  return (
    <div className="clevaro-auth flex min-h-dvh flex-col">
      <AuthHeader />
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-4 px-4 py-3 pb-36 sm:gap-6 sm:py-10 md:pb-28 lg:grid-cols-[0.95fr_1.05fr] lg:gap-10 lg:py-14">
        {/* Form — first on mobile, right column on desktop. */}
        <section className="auth-card order-1 p-4 sm:p-8 lg:order-2" aria-label={t('reg.title')}>
          {done ? (
            <div className="py-10 text-center">
              <span className="arch mx-auto flex h-20 w-20 items-center justify-center bg-primary text-primary-foreground">
                <CheckCircle2 className="h-10 w-10" aria-hidden />
              </span>
              <h1 className="display-serif mt-5 text-3xl font-bold">{t('reg.done.t')}</h1>
              <p className="mx-auto mt-2.5 max-w-md leading-relaxed text-muted-foreground">{t('reg.done.d')}</p>
              <Link href="/login" className="mt-7 inline-flex min-h-14 items-center rounded-2xl bg-primary px-8 py-3 text-lg font-bold text-primary-foreground">{t('reg.login')}</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3 sm:space-y-5">
              <div>
                <h1 className="display-serif text-2xl font-bold leading-tight sm:text-3xl">{t('reg.title')}</h1>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t('reg.sub')}</p>
              </div>
              <button
                type="button"
                onClick={() => speak(t('reg.guide'), lang)}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary/10 px-4 text-base font-semibold text-primary"
              >
                <Volume2 className="h-5 w-5 shrink-0" aria-hidden /> {t('reg.listenGuide')}
              </button>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="group" aria-label={t('reg.roleAria')}>
                {ROLES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRole(r.id)}
                    aria-pressed={role === r.id}
                    className={`tile flex min-h-24 flex-col items-center justify-center gap-1.5 border px-2 py-3 sm:min-h-[7.5rem] sm:gap-2 sm:py-4 text-sm font-bold transition ${role === r.id ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/30' : 'border-border text-muted-foreground hover:bg-muted'}`}
                  >
                    <span className={`arch-sm relative z-10 flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center text-white ${r.hue}`}>
                      <r.icon className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="relative z-10 leading-tight">{t(r.key)}</span>
                  </button>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {field('name', t('reg.name'), { required: true })}
                {field('phone', t('reg.phone'), { type: 'tel' })}
                {field('email', t('reg.email'), { required: true, type: 'email' })}
                {field('password', t('reg.password'), { required: true, type: 'password' })}
                {(role === 'PHARMACY' || role === 'LAB') && field('orgName', t('reg.org'), { required: true })}
                {role === 'DOCTOR' && <>{field('specialty', t('reg.specialty'))}{field('qualification', t('reg.qualification'))}</>}
                {role !== 'DELIVERY' && field('licenceNumber', t('reg.licence'), { required: true })}
                {role === 'DELIVERY' && field('vehicleType', t('reg.vehicle'))}
                {field('city', t('reg.city'))}
                {field('pincode', t('reg.pincode'))}
              </div>
              {(role === 'PHARMACY' || role === 'LAB') && field('address', t('reg.address'))}
              <button disabled={loading} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-4 text-lg font-bold text-primary-foreground shadow-[0_16px_30px_-14px_rgb(14_107_79/0.85)] hover:bg-primary/90 disabled:opacity-60">
                {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {loading ? t('reg.sending') : t('reg.submit')}
              </button>
              <p className="text-center text-sm text-muted-foreground">
                {t('reg.have')} <Link href="/login" className="inline-flex min-h-11 items-center font-bold text-primary hover:underline">{t('reg.login')}</Link>
              </p>
              <p className="flex items-start gap-2.5 rounded-2xl bg-secondary px-4 py-3 text-sm leading-relaxed text-muted-foreground">
                <Mic className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span>{t('auth.voiceHint')}</span>
              </p>
            </form>
          )}
        </section>

        {/* Info panel — canopy + sun arc, below form on mobile. */}
        <section className="canopy sun-arc order-2 overflow-hidden rounded-[2rem] p-6 shadow-[var(--shadow-float)] sm:p-9 lg:order-1 lg:sticky lg:top-32">
          <div className="relative z-10">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f2c14e] px-3 py-1.5 text-xs font-bold text-[#0c3b4c]">
              <ShieldCheck className="h-4 w-4" aria-hidden /> {t('login.hero.badge')}
            </span>
            <h2 className="display-serif mt-4 text-3xl font-bold leading-tight sm:text-4xl">{t('reg.home.t')}</h2>
            <p className="mt-3 leading-relaxed text-[#cfe0d6] sm:text-lg">{t('reg.home.d')}</p>
            <ol className="mt-7 space-y-3">
              {steps.map((s, i) => (
                <li key={s} className="tile flex items-center gap-4 bg-white/[0.07] p-4">
                  <span className="step-num relative z-10 shrink-0" aria-hidden>{i + 1}</span>
                  <span className="relative z-10 font-semibold leading-snug text-[#faf7f0]">{s.replace(/^\d+\.\s*/, '')}</span>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap gap-2">
              <span className="trust-pill text-xs font-semibold text-foreground">{t('pub.trust.licence')}</span>
              <span className="trust-pill text-xs font-semibold text-foreground">{t('pub.trust.rx')}</span>
              <span className="trust-pill text-xs font-semibold text-foreground">{t('pub.trust.voice')}</span>
            </div>
            <p className="mt-7 rounded-2xl bg-white/[0.07] p-4 leading-relaxed text-[#cfe0d6]">
              <strong className="text-[#faf7f0]">{t('reg.patient')}</strong> {t('reg.patient.d')}{' '}
              <Link href="/login" className="font-bold text-[#f2c14e] hover:underline">{t('reg.login')} →</Link>
            </p>
            <a href="tel:112" className="mt-4 flex min-h-14 items-center gap-3 rounded-2xl bg-[#f2c14e] px-4 py-3 font-bold text-[#0a2e3a]">
              <Phone className="h-6 w-6 shrink-0" aria-hidden />
              <span className="text-sm leading-snug sm:text-base">{t('login.emergency')}</span>
            </a>
          </div>
        </section>
      </main>
      <AuthFooter />
    </div>
  )
}
