'use client'
// Universal registration request: Pharmacy / Doctor / Lab / Delivery.
// Request -> admin verifies -> account allowed (papa rule). Premium split layout.
import * as React from 'react'
import Link from 'next/link'
import { HeartPulse, Pill, Stethoscope, FlaskConical, Truck, ShieldCheck, Loader2, CheckCircle2 } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { TopToggles } from '@/components/app/common/top-toggles'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'

const ROLES = [
  { id: 'PHARMACY', icon: Pill, key: 'reg.role.pharmacy' },
  { id: 'DOCTOR', icon: Stethoscope, key: 'reg.role.doctor' },
  { id: 'LAB', icon: FlaskConical, key: 'reg.role.lab' },
  { id: 'DELIVERY', icon: Truck, key: 'reg.role.delivery' },
] as const
type RoleId = (typeof ROLES)[number]['id']

const INPUT_CLS = 'min-h-12 w-full rounded-xl border border-border bg-background px-4 py-3 text-base outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30'

// Module-level (NOT defined inside the screen): an inner component type is
// recreated every render, remounting inputs and dropping focus per keystroke.
function Field({ k, label, type = 'text', required = false, value, onChange }: {
  k: string; label: string; type?: string; required?: boolean; value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <label className="block text-sm font-medium">{label}
      <input className={`${INPUT_CLS} mt-1`} type={type} required={required} value={value} onChange={onChange}
        autoComplete={k === 'email' ? 'email' : k === 'password' ? 'new-password' : 'off'} />
    </label>
  )
}

export function RegisterRequestScreen() {
  const t = useT()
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
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 border-b border-border/60 bg-background">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><HeartPulse className="h-5 w-5" /></span>
            <span className="font-semibold tracking-tight">Swasth</span>
          </Link>
          <TopToggles />
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-10 md:grid-cols-[1fr_1.2fr] md:py-16">
        <section className="space-y-5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary"><ShieldCheck className="h-3.5 w-3.5" /> {t('login.hero.badge')}</div>
          <h1 className="text-3xl font-bold leading-tight tracking-tight md:text-4xl">{t('reg.title')}</h1>
          <p className="text-base text-muted-foreground md:text-lg">{t('reg.sub')}</p>
          <p className="rounded-xl border border-border bg-secondary p-4 text-sm">{t('reg.steps')}</p>
          <p className="text-sm text-muted-foreground"><strong className="text-foreground">{t('reg.patient')}</strong> {t('reg.patient.d')} <Link href="/login" className="font-medium text-primary hover:underline">{t('reg.login')}</Link></p>
        </section>
        <section className="rounded-3xl border border-border/60 bg-card p-5 shadow-parcha md:p-7">
          {done ? (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
              <h2 className="mt-4 text-2xl font-bold">{t('reg.done.t')}</h2>
              <p className="mx-auto mt-2 max-w-md text-muted-foreground">{t('reg.done.d')}</p>
              <Link href="/login" className="mt-6 inline-block rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground">{t('reg.login')}</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={t('reg.roleAria')}>
                {ROLES.map((r) => (
                  <button key={r.id} type="button" onClick={() => setRole(r.id)} aria-pressed={role === r.id}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-sm font-medium ${role === r.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>
                    <r.icon className="h-5 w-5" />{t(r.key)}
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
              <button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-4 text-lg font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
                {loading && <Loader2 className="h-5 w-5 animate-spin" />}{loading ? t('reg.sending') : t('reg.submit')}
              </button>
              <p className="text-center text-sm text-muted-foreground">{t('reg.have')} <Link href="/login" className="font-medium text-primary hover:underline">{t('reg.login')}</Link></p>
            </form>
          )}
        </section>
      </main>
    </div>
  )
}
