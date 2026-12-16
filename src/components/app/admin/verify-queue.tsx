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
import { Eyebrow } from '@/components/design/eyebrow'
import { LoadingState, ErrorState } from '@/components/app/common/states'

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
    <div className={embedded ? 'theme-work bg-sw-cream text-sw-ink' : 'theme-work min-h-dvh bg-sw-cream text-sw-ink'}>
      {!embedded && (
      <header className="sticky top-0 z-40 border-b border-sw-hairline bg-sw-cream">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5" aria-label={t('pub.aria.home')}>
            <span className="flex size-12 items-center justify-center rounded-full bg-sw-forest text-sw-lime"><HeartPulse className="h-5 w-5" aria-hidden /></span>
            <span className="sw-wordmark text-2xl text-sw-forest">Swasth<span className="sw-wordmark-dot">.</span></span>
          </Link>
          <TopToggles />
        </div>
      </header>
      )}
      <div className={embedded ? 'mx-auto max-w-4xl space-y-6' : 'mx-auto max-w-4xl space-y-10 px-4 py-10'}>
        <section className="rounded-[1.75rem] bg-sw-mint p-5 sm:p-8">
          <Eyebrow className="text-sw-forest">{t('admin4.verify.eyebrow')}</Eyebrow>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-[34px] font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-4xl">{t('admin.verify.t')}</h1>
              <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-5xl font-bold tabular-nums tracking-tight text-sw-forest">{groups.reduce((n, [, , items]) => n + items.length, 0)}</span>
                <span className="text-lg text-sw-muted">{t('admin4.verify.queueLabel')}</span>
              </p>
            </div>
            {/* Admin seedha ID bhi bana sakta hai (temp password, first-login change) */}
            <AdminCreateIdButton onCreated={load} />
          </div>
        </section>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !data ? (
          <LoadingState message={t('adm.verify.loading')} />
        ) : groups.map(([kind, label, items]) => (
          <section key={kind} aria-label={label}>
            <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-2xl font-bold tracking-tight text-sw-forest">{label} <span className="text-3xl font-bold tabular-nums tracking-tight">{items.length}</span><span className="text-base font-normal text-sw-muted">{t('admin4.verify.queueLabel')}</span></h2>
            {items.length === 0 && (
              <p className="flex min-h-12 items-center gap-2 rounded-full bg-sw-sage px-4 text-base font-medium text-sw-forest">
                <ShieldCheck className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />
                {t('adm.verify.none')}
              </p>
            )}
            <div className="space-y-3">
              {items.map((i: any) => (
                <article key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[1.375rem] border border-sw-hairline bg-sw-card p-5 transition-colors hover:border-sw-olive/60">
                  <div className="min-w-0 text-base">
                    <p className="text-lg font-bold text-sw-forest">{i.name || i.user?.name}{i.specialty ? ` · ${i.specialty}` : ''}</p>
                    <p className="mt-0.5 break-words text-sw-muted">{i.user?.email || i.email} · {i.user?.phone || i.phone || ''}{i.city ? ` · ${i.city}` : ''}</p>
                    <p className="mt-0.5 text-sw-muted">{t('adm.verify.licence')} {i.drugLicenseNumber || i.licenseNumber || i.licenceNumber || i.registrationNumber || '—'}</p>
                    {i.licenceExpiryDate && (
                      <p className="mt-0.5 text-sw-muted">{t('adm.verify.licenceExpiry')} {new Date(i.licenceExpiryDate).toLocaleDateString()}</p>
                    )}
                    {i.licenceDocumentUrl && (
                      <p className="mt-0.5">
                        <a href={i.licenceDocumentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline">
                          {t('adm.verify.licenceDocument')}
                        </a>
                      </p>
                    )}
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto sm:shrink-0">
                    <button disabled={busyId === i.id} onClick={() => act(kind, i.id, 'APPROVED')} className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 whitespace-normal rounded-full bg-sw-forest py-2.5 pe-2 ps-6 text-base font-bold text-sw-cream transition-[color,background-color,transform] duration-200 ease-out hover:bg-sw-forest-deep active:scale-[0.98] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60 sm:flex-none">{t('adm.verify.allow')}<span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">↗</span></button>
                    <button disabled={busyId === i.id} onClick={() => act(kind, i.id, 'REJECTED')} className="min-h-14 flex-1 whitespace-normal rounded-full border border-sw-hairline bg-sw-card px-6 py-2.5 text-base font-bold text-sw-forest transition-[color,background-color,transform] duration-200 ease-out hover:border-destructive/50 hover:text-destructive active:scale-[0.98] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60 sm:flex-none">{t('adm.verify.reject')}</button>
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
