'use client'
// Admin: registration requests verify & allow (pharmacy/doctor/lab/
// delivery). Full i18n via t(); language + voice toggles at the top.
// Shared by /admin/verify page (standalone, own header) and the in-shell
// admin-verify view (embedded: shell Topbar is the only header — no double
// header, no nested <main>, no double page padding).
import * as React from 'react'
import Link from 'next/link'
import { HeartPulse, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api-client'
import { useT } from '@/components/app/common/use-t'
import { TopToggles } from '@/components/app/common/top-toggles'
import { toast } from 'sonner'
import { AdminCreateIdButton } from '@/components/app/admin/create-id'

export function AdminVerifyQueue({ embedded = false }: { embedded?: boolean } = {}) {
  const t = useT()
  const [data, setData] = React.useState<any>(null)
  const [nonce, setNonce] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const load = () => setNonce((n) => n + 1)
  React.useEffect(() => {
    setError(null)
    api.get<any>('/admin/registration-requests').then(setData)
      .catch((e: any) => setError(e?.message || t('adm.verify.adminRequired')))
    // t identity changes per render; refetch only on mount / explicit load()
  }, [nonce])
  const act = async (kind: string, id: string, status: string) => {
    const reason = status === 'REJECTED' ? window.prompt(t('adm.verify.reason')) || '' : undefined
    if (status === 'REJECTED' && !reason) return
    setBusyId(id)
    try {
      await api.post('/admin/registration-requests', { kind, id, status, reason })
      toast.success(t('adm.verify.done', { status }))
      load()
    } catch (e: any) { toast.error(e?.message || t('panel.failed')) }
    finally { setBusyId(null) }
  }
  const groups: [string, string, any[]][] = data ? [
    ['PHARMACY', t('adm.verify.g.pharmacy'), data.pharmacies ?? []],
    ['DOCTOR', t('adm.verify.g.doctor'), data.doctors ?? []],
    ['LAB', t('adm.verify.g.lab'), data.labs ?? []],
    ['DELIVERY', t('adm.verify.g.delivery'), data.delivery ?? []],
  ] : []
  return (
    <div className={embedded ? 'theme-work bg-background text-foreground' : 'theme-work min-h-dvh bg-background text-foreground'}>
      {!embedded && (
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5" aria-label={t('pub.aria.home')}>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><HeartPulse className="h-5 w-5" aria-hidden /></span>
            <span className="font-semibold tracking-tight">Swasth</span>
          </Link>
          <TopToggles />
        </div>
      </header>
      )}
      <div className={embedded ? 'mx-auto max-w-4xl space-y-6' : 'mx-auto max-w-4xl space-y-10 px-4 py-10'}>
        <div>
          <p className="nadi-eyebrow flex items-center gap-1.5"><ShieldCheck className="h-4 w-4" aria-hidden /> Admin</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-bold tracking-tight">{t('admin.verify.t')}</h1>
            {/* Admin seedha ID bhi bana sakta hai (temp password, first-login change) */}
            <AdminCreateIdButton onCreated={load} />
          </div>
          <div className="nadi-rekha mt-4" aria-hidden />
        </div>
        {error ? (
          <div className="rounded-2xl border border-border/60 bg-card p-6 shadow-parcha" role="alert">
            <p className="text-destructive">{error}</p>
            <button onClick={load} className="mt-4 min-h-12 rounded-full border border-border px-5 py-2.5 font-medium">Retry</button>
          </div>
        ) : !data ? (
          <p className="rounded-2xl border border-border/60 bg-card p-6 text-muted-foreground shadow-parcha" role="status">{t('adm.verify.loading')}</p>
        ) : groups.map(([kind, label, items]) => (
          <section key={kind} aria-label={label}>
            <h2 className="mb-3 text-lg font-semibold">{label} <span className="text-sm font-medium text-muted-foreground">· {t('adm.verify.pending', { count: items.length })}</span></h2>
            {items.length === 0 && <p className="rounded-2xl border border-border/60 bg-card p-5 text-sm text-muted-foreground shadow-parcha">{t('adm.verify.none')}</p>}
            <div className="space-y-3">
              {items.map((i: any) => (
                <article key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card p-5 shadow-parcha">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">{i.name || i.user?.name}{i.specialty ? ` · ${i.specialty}` : ''}</p>
                    <p className="mt-0.5 break-words text-muted-foreground">{i.user?.email || i.email} · {i.user?.phone || i.phone || ''}{i.city ? ` · ${i.city}` : ''}</p>
                    <p className="mt-0.5 text-muted-foreground">{t('adm.verify.licence')} {i.drugLicenseNumber || i.licenseNumber || i.licenceNumber || i.registrationNumber || '—'}</p>
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto sm:shrink-0">
                    <button disabled={busyId === i.id} onClick={() => act(kind, i.id, 'APPROVED')} className="min-h-12 flex-1 whitespace-normal disabled:opacity-60 rounded-full bg-primary px-5 sm:flex-none py-2.5 font-semibold text-primary-foreground transition hover:bg-primary/90 active:scale-[0.98]">{t('adm.verify.allow')}</button>
                    <button disabled={busyId === i.id} onClick={() => act(kind, i.id, 'REJECTED')} className="min-h-12 flex-1 whitespace-normal disabled:opacity-60 rounded-full border border-border px-5 sm:flex-none py-2.5 font-medium transition hover:border-destructive/50 hover:text-destructive active:scale-[0.98]">{t('adm.verify.reject')}</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
