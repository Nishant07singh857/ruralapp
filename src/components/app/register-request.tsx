'use client'
// Register = Apply form, big-company style: one centered card, only
// two options (Login | Register/Apply tabs). Pharmacy / Doctor / Lab /
// Delivery / Other reach out, fill the form, and wait in pending
// verification — account activates only after admin verifies (papa
// rule, enforced by /auth/register-request: active=false + PENDING).
// Language + voice toggles stay in the top header (AuthHeader);
// bottom clearance keeps controls clear of the floating mic.
import * as React from 'react'
import Link from 'next/link'
import { Pill, Stethoscope, FlaskConical, Truck, Sparkles, ShieldCheck, Loader2, CheckCircle2, Volume2, ArrowRight } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { AuthHeader, AuthFooter, AuthTabs } from '@/components/app/auth/auth-chrome'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { speak } from '@/lib/voice/speech'

const ROLES = [
  { id: 'PHARMACY', icon: Pill, key: 'reg.role.pharmacy', hue: 'bg-[#0e7c6b]' },
  { id: 'DOCTOR', icon: Stethoscope, key: 'reg.role.doctor', hue: 'bg-[#b5502a]' },
  { id: 'LAB', icon: FlaskConical, key: 'reg.role.lab', hue: 'bg-[#1d5c8a]' },
  { id: 'DELIVERY', icon: Truck, key: 'reg.role.delivery', hue: 'bg-[#178a7a]' },
  { id: 'OTHER', icon: Sparkles, key: 'reg.role.other', hue: 'bg-[#8a5a12]' },
] as const
type RoleId = (typeof ROLES)[number]['id']

const INPUT_CLS = 'min-h-14 w-full rounded-2xl border border-border bg-background px-4 py-3 text-base outline-none transition focus:border-[#0e7c6b] focus:ring-2 focus:ring-[#0e7c6b]/30'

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
    e.preventDefault()
    // OTHER has no backend role yet — its panel below routes the
    // applicant honestly instead of posting a doomed request.
    if (role === 'OTHER') return
    setLoading(true)
    try { await api.post('/auth/register-request', { role, ...f }); setDone(true) }
    catch (err: any) { toast.error(err?.message || t('panel.failed')) } finally { setLoading(false) }
  }
  const steps = t('reg.steps').split('·').map((s) => s.trim()).filter(Boolean)

  return (
    <div className="clevaro-auth flex min-h-dvh flex-col">
      <AuthHeader />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-start gap-4 px-4 py-5 pb-36 sm:py-10 md:pb-28">
        {/* Apply card — first, and the only card. */}
        <section className="auth-card order-1 p-5 sm:p-8" aria-label={t('reg.title')}>
          {done ? (
            <div className="py-8 text-center">
              <span className="arch mx-auto flex h-20 w-20 items-center justify-center bg-[#0e7c6b] text-white">
                <CheckCircle2 className="h-10 w-10" aria-hidden />
              </span>
              <h1 className="display-serif mt-5 text-3xl font-bold">{t('reg.done.t')}</h1>
              <p className="mx-auto mt-2.5 max-w-md leading-relaxed text-muted-foreground">{t('reg.done.d')}</p>
              <Link href="/login" className="mt-7 inline-flex min-h-14 items-center rounded-2xl bg-[#0c3b4c] px-8 py-3 text-lg font-bold text-white">{t('reg.login')}</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <AuthTabs active="register" />
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 max-w-md">
                  <h1 className="display-serif text-2xl font-bold leading-tight sm:text-3xl">{t('reg.title')}</h1>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t('reg.sub')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => speak(t('reg.guide'), lang)}
                  className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#0e7c6b]/10 px-3.5 text-sm font-semibold text-[#0e7c6b]"
                >
                  <Volume2 className="h-4 w-4 shrink-0" aria-hidden /> {t('reg.listenGuide')}
                </button>
              </div>

              {/* Pending-verification flow, one compact line of steps. */}
              <ol className="flex flex-wrap gap-x-5 gap-y-2 rounded-2xl bg-[#f2c14e]/15 px-4 py-3">
                {steps.map((s, i) => (
                  <li key={s} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#0c3b4c]">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#f2c14e] text-xs font-bold" aria-hidden>{i + 1}</span>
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
                    className={`relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-[1.25rem] border px-2 py-3 text-sm font-bold transition ${role === r.id ? 'border-[#0e7c6b] bg-[#0e7c6b]/10 text-[#0c3b4c] ring-2 ring-[#0e7c6b]/30' : 'border-border text-muted-foreground hover:bg-muted'}`}
                  >
                    {role === r.id && <span className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full bg-[#f2c14e]" aria-hidden />}
                    <span className={`arch-sm flex h-11 w-11 items-center justify-center text-white ${r.hue}`}>
                      <r.icon className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="leading-tight">{t(r.key)}</span>
                  </button>
                ))}
                {/* Sixth cell: the pending-verification promise. */}
                <div className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-[1.25rem] border border-dashed border-[#f2c14e] bg-[#f2c14e]/10 px-2 py-3 text-center text-sm font-bold text-[#0c3b4c]">
                  <ShieldCheck className="h-7 w-7 text-[#8a5a12]" aria-hidden />
                  <span className="leading-tight">{t('reg.verifyTile')}</span>
                </div>
              </div>

              {role === 'OTHER' ? (
                <div className="rounded-2xl border border-border bg-muted/50 px-4 py-4">
                  <p className="leading-relaxed text-muted-foreground">{t('reg.other.d')}</p>
                  <Link href="/login" className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-[#0c3b4c] px-5 font-bold text-white">
                    {t('reg.login')} <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              ) : (
                <>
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
                  <button disabled={loading} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#0c3b4c] px-6 py-4 text-lg font-bold text-white shadow-[0_16px_30px_-14px_rgb(12_59_76/0.85)] transition hover:bg-[#0e7c6b] disabled:opacity-60">
                    {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                    {loading ? t('reg.sending') : t('reg.submit')}
                  </button>
                </>
              )}

              <p className="text-center text-sm text-muted-foreground">
                {t('reg.have')} <Link href="/login" className="inline-flex min-h-11 items-center font-bold text-[#0e7c6b] hover:underline">{t('reg.login')}</Link>
              </p>
            </form>
          )}

          {/* Patients need no registration — merged into this same
              card (papa: neeche wali alag line hatao, ek hi card). */}
          <p className="mt-6 border-t border-dashed border-border pt-4 text-center text-sm leading-relaxed text-muted-foreground">
            <strong className="text-foreground">{t('reg.patient')}</strong> {t('reg.patient.d')}{' '}
            <Link href="/login" className="inline-flex min-h-11 items-center font-bold text-[#0e7c6b] hover:underline">{t('reg.login')} →</Link>
          </p>
        </section>
      </main>
      <AuthFooter />
    </div>
  )
}
