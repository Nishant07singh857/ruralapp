'use client'
// Register = Apply form, FemTech/Lunara exact (owner reference):
// pastel gradient + glass card, centred wordmark/headline, labels
// above pill inputs, black pill primary. Pharmacy / Doctor / Lab /
// Delivery / Other reach out, fill the form, and wait in pending
// verification — account activates only after admin verifies (papa
// rule, enforced by /auth/register-request: active=false + PENDING).
// Voice toggle stays in the top header (AuthHeader); no language selector;
// form first on mobile (order-1, pb-36 mic clearance), quiet panel
// beside it on desktop (lg:order-1 / card lg:order-2). Logic intact.
import * as React from 'react'
import Link from 'next/link'
import { Pill, Stethoscope, FlaskConical, Truck, Sparkles, ShieldCheck, Loader2, CheckCircle2, Volume2, ArrowRight } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter, AuthTabs, AuthCardHead, AuthVoiceHint, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { speak } from '@/lib/voice/speech'

const ROLES = [
  { id: 'PHARMACY', icon: Pill, key: 'reg.role.pharmacy', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'DOCTOR', icon: Stethoscope, key: 'reg.role.doctor', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'LAB', icon: FlaskConical, key: 'reg.role.lab', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'DELIVERY', icon: Truck, key: 'reg.role.delivery', hue: 'bg-sw-mint text-sw-forest' },
  { id: 'OTHER', icon: Sparkles, key: 'reg.role.other', hue: 'bg-sw-mint text-sw-forest' },
] as const
type RoleId = (typeof ROLES)[number]['id']

const INPUT_CLS = 'min-h-14 w-full rounded-full border border-sw-hairline bg-white px-6 py-3 text-base text-sw-ink outline-none transition focus:ring-2 focus:ring-sw-olive/50'

const AUTOCOMPLETE: Record<string, string> = {
  name: 'name', phone: 'tel', email: 'email', password: 'new-password',
  orgName: 'organization', address: 'street-address', city: 'address-level2', pincode: 'postal-code',
}
const INPUT_MODE: Record<string, React.HTMLAttributes<HTMLInputElement>['inputMode']> = {
  phone: 'tel', pincode: 'numeric', email: 'email',
}

// Module-level (NOT defined inside the screen): an inner component type is
// recreated every render, remounting inputs and dropping focus per keystroke.
function Field({ k, label, type = 'text', required = false, value, onChange, hint, min }: {
  k: string; label: string; type?: string; required?: boolean; value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; hint?: string; min?: string
}) {
  return (
    <label className="block text-base font-bold text-sw-ink">{label}
      <input
        className={`${INPUT_CLS} mt-2 font-normal`}
        type={type}
        required={required}
        value={value}
        onChange={onChange}
        autoComplete={AUTOCOMPLETE[k] ?? 'off'}
        inputMode={INPUT_MODE[k]}
        min={min}
      />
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
    <Field key={k} k={k} label={label} type={opts.type} required={opts.required} hint={opts.hint} min={opts.min} value={f[k] || ''} onChange={set(k)} />
  )
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    // OTHER has no backend role yet — its panel below routes the
    // applicant honestly instead of posting a doomed request.
    if (role === 'OTHER') return
    setLoading(true)
    // Licence evidence is required for pharmacy/doctor/lab (server
    // fails closed without number+future expiry+document); delivery
    // must not send stale/empty licence fields.
    const payload: Record<string, string> = { role, ...f }
    if (role === 'DELIVERY') { delete payload.licenceNumber; delete payload.licenceExpiryDate; delete payload.licenceDocumentUrl }
    try { await api.post('/auth/register-request', payload); setDone(true) }
    catch (err: any) { toast.error(err?.message || t('panel.failed')) } finally { setLoading(false) }
  }
  const steps = t('reg.steps').split('·').map((s) => s.trim()).filter(Boolean)

  return (
    <div className="femtech-auth flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-start gap-4 px-4 py-4 pb-36 sm:py-8 lg:flex-row lg:items-start lg:justify-center lg:gap-10 md:pb-28">
        {/* Apply card — first on mobile, right on desktop. */}
        <section
          className="auth-card order-1 auth-glass w-full max-w-2xl self-center rounded-[2rem] border border-white/90 bg-white/75 p-6 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl sm:p-8 lg:order-2"
          aria-label={t('reg.title')}
        >
          {done ? (
            <div className="py-8 text-center">
              <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-sw-ink text-white">
                <CheckCircle2 className="h-10 w-10" aria-hidden />
              </span>
              <h1 className="mt-5 text-3xl font-semibold tracking-tight">{t('reg.done.t')}</h1>
              <p className="mx-auto mt-2.5 max-w-md text-base leading-relaxed text-sw-muted">{t('reg.done.d')}</p>
              <Link href="/login" className="mt-7 inline-flex min-h-14 items-center rounded-full bg-sw-ink px-8 py-3 text-lg font-bold text-white">{t('reg.login')}</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-6">
              <AuthTabs active="register" />
              <AuthCardHead title={t('reg.title')} subtitle={t('reg.sub')} />
              <div className="-mt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => speak(t('reg.guide'), lang)}
                  className="flex min-h-12 items-center gap-1.5 rounded-full bg-white/80 px-4 text-base font-semibold text-sw-forest"
                >
                  <Volume2 className="h-5 w-5 shrink-0" aria-hidden /> {t('reg.listenGuide')}
                </button>
              </div>

              {/* Pending-verification flow, one compact line of steps. */}
              <ol className="flex flex-wrap gap-x-5 gap-y-2 rounded-full bg-white/70 px-5 py-3">
                {steps.map((s, i) => (
                  <li key={s} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-sw-ink">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sw-lime text-xs font-bold text-sw-forest" aria-hidden>{i + 1}</span>
                    <span className="leading-snug">{s.replace(/^\d+\.\s*/, '')}</span>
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
                    className={`relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-[1.75rem] px-2 py-3 text-base font-bold transition ${role === r.id ? 'bg-white text-sw-ink ring-2 ring-sw-ink' : 'bg-white/60 text-sw-muted hover:bg-white'}`}
                  >
                    {role === r.id && <span className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full bg-sw-olive" aria-hidden />}
                    <span className={`flex h-11 w-11 items-center justify-center rounded-full ${r.hue}`}>
                      <r.icon className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="leading-tight">{t(r.key)}</span>
                  </button>
                ))}
                {/* Sixth cell: the pending-verification promise. */}
                <div className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-[1.75rem] border border-dashed border-sw-olive/60 bg-white/40 px-2 py-3 text-center text-base font-bold text-sw-forest">
                  <ShieldCheck className="h-7 w-7 text-sw-olive" aria-hidden />
                  <span className="leading-tight">{t('reg.verifyTile')}</span>
                </div>
              </div>

              {role === 'OTHER' ? (
                <div className="rounded-[1.75rem] bg-white/70 px-5 py-5">
                  <p className="text-base leading-relaxed text-sw-muted">{t('reg.other.d')}</p>
                  <Link href="/login" className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-ink px-5 font-bold text-white">
                    {t('reg.login')} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
                  </Link>
                </div>
              ) : (
                <>
                  <div className="grid gap-5 sm:grid-cols-2">
                    {field('name', t('reg.name'), { required: true })}
                    {field('phone', t('reg.phone'), { type: 'tel' })}
                    {field('email', t('reg.email'), { required: true, type: 'email' })}
                    {field('password', t('reg.password'), { required: true, type: 'password' })}
                    {(role === 'PHARMACY' || role === 'LAB') && field('orgName', t('reg.org'), { required: true })}
                    {role === 'DOCTOR' && <>{field('specialty', t('reg.specialty'))}{field('qualification', t('reg.qualification'))}</>}
                    {role !== 'DELIVERY' && field('licenceNumber', t('reg.licence'), { required: true })}
                    {role !== 'DELIVERY' && field('licenceExpiryDate', t('reg.licenceExpiry'), { required: true, type: 'date', min: new Date().toISOString().slice(0, 10) })}
                    {role !== 'DELIVERY' && field('licenceDocumentUrl', t('reg.licenceDocument'), { required: true, type: 'url', hint: t('reg.licenceDocumentHint') })}
                    {role === 'DELIVERY' && field('vehicleType', t('reg.vehicle'))}
                    {field('city', t('reg.city'))}
                    {field('pincode', t('reg.pincode'))}
                  </div>
                  {(role === 'PHARMACY' || role === 'LAB') && field('address', t('reg.address'))}
                  <button disabled={loading} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-sw-ink px-6 py-4 text-lg font-bold text-white transition active:scale-[0.98] disabled:opacity-60">
                    {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                    {loading ? t('reg.sending') : t('reg.submit')}
                  </button>
                </>
              )}

              <p className="text-center text-base text-sw-muted">
                {t('reg.have')} <Link href="/login" className="inline-flex min-h-12 items-center font-bold text-sw-forest hover:underline">{t('reg.login')}</Link>
              </p>
            </form>
          )}

          {/* Patients need no registration — one quiet line, same card. */}
          <p className="mt-6 border-t border-dashed border-sw-ink/25 pt-4 text-center text-base leading-relaxed text-sw-muted">
            <strong className="text-sw-ink">{t('reg.patient')}</strong> {t('reg.patient.d')}{' '}
            <Link href="/login" className="inline-flex min-h-12 items-center font-bold text-sw-forest hover:underline">{t('reg.login')} →</Link>
          </p>
          <AuthVoiceHint hint={t('auth.voiceHint')} />
        </section>

        {/* Desktop-only quiet panel (form stays first on mobile). */}
        <aside className="order-2 hidden max-w-md pt-10 lg:order-1 lg:block" aria-hidden>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-4 py-2 text-sm font-bold text-sw-forest">
            <ShieldCheck className="h-4 w-4" /> {t('reg.verifyTile')}
          </p>
          <p className="mt-6 text-4xl font-medium leading-[1.2] tracking-tight text-sw-ink">{t('reg.home.t')}</p>
          <p className="mt-4 text-lg leading-relaxed text-sw-muted">{t('reg.home.d')}</p>
        </aside>
      </main>
      <AuthFooter />
    </div>
  )
}
