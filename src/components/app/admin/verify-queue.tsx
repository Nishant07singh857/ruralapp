'use client'
// Admin: registration requests verify & allow (pharmacy/doctor/lab/
// delivery/ASHA). Full i18n via t(). No voice toggle: voice is
// patient section only (owner rule 2026-12-23).
// Rendered inside the app shell (admin-verify view; /admin/verify route
// also goes through AppShell since panel audit 2026-12-25, so chrome —
// sidebar, language, dark, notifications, logout — is identical).
import * as React from 'react'
import Link from 'next/link'
import { HeartPulse, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api-client'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { toast } from 'sonner'
import { AdminCreateIdButton } from '@/components/app/admin/create-id'
import { AdminHero, HeroStat, AgePill, SkeletonRows, ageInfo, safeArr, LoadMore, RefreshError } from './shared'
import { ProgressRing } from '@/components/design/progress-ring'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { ErrorState } from '@/components/app/common/states'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { friendlyError } from '@/lib/friendly-error'
import { licenceApproveBlockers } from '@/components/app/common/validate'
import { fmtDate, fmtNumber } from '@/components/app/common/format-date'

export function AdminVerifyQueue({ embedded = false }: { embedded?: boolean } = {}) {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [data, setData] = React.useState<any>(null)
  const [nonce, setNonce] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [reasons, setReasons] = React.useState<Record<string, string>>({})
  const [query, setQuery] = React.useState('')
  const [visible, setVisible] = React.useState(20)
  const [loading, setLoading] = React.useState(true)
  // Rejection reasons draft-restore (session only).
  React.useEffect(() => {
    try {
      const raw = sessionStorage.getItem('admin-verify-reasons')
      if (raw) setReasons(JSON.parse(raw) || {})
    } catch { /* ignore */ }
  }, [])
  React.useEffect(() => {
    try { sessionStorage.setItem('admin-verify-reasons', JSON.stringify(reasons)) } catch { /* ignore */ }
  }, [reasons])
  const load = () => setNonce((n) => n + 1)
  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    api.get<any>('/admin/registration-requests')
      .then((d) => { if (!cancelled) { setData(d ?? {}); setError(null) } })
      .catch((e: any) => { if (!cancelled) setError(friendlyError(e, t('adm.verify.adminRequired'))) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // t identity changes per render; refetch only on mount / explicit load()
  }, [nonce])
  const act = async (kind: string, id: string, status: string, item?: any) => {
    if (busyId) return
    const reason = status === 'REJECTED' ? (reasons[id] || '').trim() : undefined
    if (status === 'REJECTED' && reason!.length < 3) { toast.error(t('adm.verify.reason')); return }
    if (status === 'APPROVED' && kind !== 'ASHA' && kind !== 'DELIVERY' && item) {
      const blockers = licenceApproveBlockers({
        licenceNumber: item.drugLicenseNumber || item.licenseNumber || item.licenceNumber || item.registrationNumber,
        documentUrl: item.licenceDocumentUrl,
        expiresAt: item.licenceExpiryDate,
      })
      if (blockers.length > 0) {
        const labels = blockers.map((b) =>
          b === 'number' ? t('lic.number') : b === 'document' ? t('lic.documentUrl') : t('lic.expiry'))
        toast.error(`${t('common.error')}: ${labels.join(', ')}`)
        return
      }
    }
    if (!await confirm(status === 'APPROVED' ? t('adm.verify.allow') : t('adm.verify.reject'), { destructive: status === 'REJECTED' })) return
    setBusyId(id)
    try {
      await api.post('/admin/registration-requests', { kind, id, status, reason })
      toast.success(t('adm.verify.done', { status: status === 'APPROVED' ? t('adm.verify.allow') : t('adm.verify.reject') }))
      setReasons((r) => { const next = { ...r }; delete next[id]; return next })
      load()
    } catch (e) { toast.error(friendlyError(e, t('panel.failed'))) }
    finally { setBusyId(null) }
  }
  const groups: [string, string, any[]][] = data ? [
    ['PHARMACY', t('adm.verify.g.pharmacy'), safeArr<any>(data.pharmacies).filter((i) => i && i.id)],
    ['DOCTOR', t('adm.verify.g.doctor'), safeArr<any>(data.doctors).filter((i) => i && i.id)],
    ['LAB', t('adm.verify.g.lab'), safeArr<any>(data.labs).filter((i) => i && i.id)],
    ['DELIVERY', t('adm.verify.g.delivery'), safeArr<any>(data.delivery).filter((i) => i && i.id)],
    ['ASHA', t('adm.verify.g.asha'), safeArr<any>(data.asha).filter((i) => i && i.id)],
  ] : []
  const matches = (i: any) => {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return [i.name, i.user?.name, i.user?.email, i.email, i.city, i.village, i.user?.phone, i.phone,
      i.drugLicenseNumber, i.licenseNumber, i.licenceNumber, i.registrationNumber, i.id]
      .filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
  }
  return (
    <div className={embedded ? 'theme-work bg-sw-cream text-sw-ink' : 'theme-work min-h-dvh bg-sw-cream text-sw-ink'}>
      {confirmDialog}
      {!embedded && (
      <header className="sticky top-0 z-40 border-b border-sw-hairline bg-sw-cream">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5" aria-label={t('pub.aria.home')}>
            <span className="flex size-12 items-center justify-center rounded-full bg-sw-forest text-sw-lime"><HeartPulse className="h-5 w-5" aria-hidden /></span>
            <span className="sw-wordmark text-lg text-sw-forest">Swasth<span className="sw-wordmark-dot">.</span></span>
          </Link>
          <span className="flex items-center gap-2">
            <Link href="/admin" className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest">{t('admin.title')}</Link>
          </span>
        </div>
      </header>
      )}
      <div className={embedded ? 'mx-auto max-w-4xl space-y-6' : 'mx-auto max-w-4xl space-y-10 px-4 py-10'}>
        <AdminHero
          eyebrow={t('admin4.verify.eyebrow')}
          title={t('admin.verify.t')}
          sub={t('admin6.verify.heroSub')}
          value={fmtNumber(groups.reduce((n, [, , items]) => n + items.length, 0))}
          valueLabel={t('admin4.verify.queueLabel')}
          action={<AdminCreateIdButton onCreated={load} />}
        >
          <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
            {groups.map(([kind, label, items]) => (
              <HeroStat key={kind} label={label} value={<span aria-live="polite">{items.length}</span>} sub={items.length > 0 ? t('admin6.verify.waitingReview') : t('adm.verify.none')} />
            ))}
          </div>
        </AdminHero>
        {error && data ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
        {data ? (
          <div className="relative">
            <input
              type="search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setVisible(20) }}
              placeholder={t('common.search')}
              aria-label={t('common.search')}
              className="min-h-14 w-full rounded-2xl border border-input bg-sw-card px-5 pe-14 text-base text-sw-ink outline-none focus:ring-[3px] focus:ring-sw-olive/40 [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button type="button" aria-label={t('v6.doc.common.clearSearch')} onClick={() => setQuery('')} className="absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                <span aria-hidden className="text-xl leading-none">×</span>
              </button>
            ) : null}
          </div>
        ) : null}
        {error && !data ? (
          <ErrorState message={error} onRetry={load} />
        ) : !data ? (
          <SkeletonRows label={t('adm.verify.loading')} rows={5} />
        ) : groups.every(([, , items]) => items.length === 0) ? (
          <EmptyArt kind="shield" title={t('adm.verify.none')} sub={t('admin6.verify.allClearSub')} />
        ) : query.trim() && groups.every(([, , rawItems]) =>
            rawItems.filter(matches).length === 0) ? (
          <EmptyArt
            kind="search"
            title={t('v6.lab.noTestMatch')}
            action={(
              <button type="button" onClick={() => setQuery('')} className="min-h-12 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                {t('v6.doc.common.clearSearch')}
              </button>
            )}
          />
        ) : groups.map(([kind, label, rawItems]) => {
          const items = rawItems.filter(matches)
          if (items.length === 0) return null
          const sorted = [...items].sort((a, b) =>
            String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
          const dated = sorted.filter((i: any) => ageInfo(i.createdAt))
          const stale = dated.filter((i: any) => (ageInfo(i.createdAt)?.hours ?? 0) >= 24).length
          const stalePct = dated.length > 0 ? Math.round((stale / dated.length) * 100) : null
          return (
          <SectionCard
            key={kind}
            eyebrow={t('admin6.verify.queueEyebrow')}
            title={label}
            action={(
              <span className="flex items-center gap-3">
                {stalePct != null && items.length > 0 && (
                  <ProgressRing value={stalePct} size={56} stroke={7} label={`${stalePct}%`} />
                )}
                <span className="rounded-full bg-sw-forest px-3.5 py-1.5 text-base font-bold tabular-nums text-sw-lime">
                  {items.length} {t('admin4.verify.queueLabel')}
                </span>
              </span>
            )}
          >
            {stalePct != null && items.length > 0 && (
              <p className="-mt-1 mb-3 text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">
                {t('admin6.verify.olderThanDay', { pct: stalePct, n: stale })}
              </p>
            )}
            {(
              <div className="space-y-3">
                {sorted.slice(0, visible).map((i: any) => (
                  <article key={i.id} className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-sw-hairline bg-sw-card p-4 transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)] sm:p-5">
                    <div className="flex min-w-0 flex-1 basis-64 items-start gap-3.5">
                      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-forest text-base font-bold text-sw-lime">
                        {String(i.name || i.user?.name || '?').trim().split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}
                      </span>
                      <div className="min-w-0 text-base">
                        <p className="flex flex-wrap items-center gap-2 text-lg font-bold text-sw-forest">
                          {i.name || i.user?.name || '—'}{i.specialty ? ` · ${i.specialty}` : ''}
                          <AgePill iso={i.createdAt} t={t} />
                        </p>
                        <p className="mt-0.5 break-words text-sw-muted">{i.user?.email || i.email} · {formatPhoneIN(i.user?.phone || i.phone)}{i.city ? ` · ${i.city}` : ''}</p>
                        {i.village && (
                          <p className="mt-0.5 text-sw-muted">{t('adm.verify.village')} <span className="font-semibold text-sw-ink">{i.village}</span></p>
                        )}
                        {kind !== 'ASHA' && kind !== 'DELIVERY' && (
                          <p className="mt-0.5 text-sw-muted">{t('adm.verify.licence')} <span className="font-mono text-sm font-semibold text-sw-ink">{i.drugLicenseNumber || i.licenseNumber || i.licenceNumber || i.registrationNumber || '—'}</span></p>
                        )}
                        {i.licenceExpiryDate && (
                          <p className="mt-0.5 text-sw-muted">{t('adm.verify.licenceExpiry')} {fmtDate(i.licenceExpiryDate)}</p>
                        )}
                        {i.licenceDocumentUrl && /^https?:\/\//i.test(i.licenceDocumentUrl) && (
                          <p className="mt-0.5">
                            <a href={i.licenceDocumentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center font-bold text-sw-forest underline underline-offset-4">
                              {t('adm.verify.licenceDocument')} ↗
                            </a>
                          </p>
                        )}
                      </div>
                    </div>
                    <label className="w-full">
                      <span className="mb-1 block text-base font-bold text-sw-ink">{t('adm.verify.reason')}</span>
                      <input
                        value={reasons[i.id] || ''}
                        onChange={(e) => setReasons((r) => ({ ...r, [i.id]: e.target.value }))}
                        className="min-h-12 w-full rounded-2xl border border-input bg-sw-card px-4 text-base text-sw-ink outline-none focus:ring-[3px] focus:ring-sw-olive/40"
                      />
                    </label>
                    <div className="flex w-full gap-6 sm:w-auto sm:shrink-0">
                      <button disabled={busyId !== null} onClick={() => act(kind, i.id, 'APPROVED', i)} className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 whitespace-normal rounded-full bg-sw-forest py-2.5 pe-2 ps-6 text-base font-bold text-sw-cream transition-[color,background-color,transform] duration-200 ease-out hover:bg-sw-forest-deep active:scale-[0.98] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive disabled:opacity-60 sm:flex-none">{t('adm.verify.allow')}<span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">↗</span></button>
                      <button disabled={busyId !== null} onClick={() => act(kind, i.id, 'REJECTED', i)} className="min-h-14 flex-1 whitespace-normal rounded-full border border-destructive/50 bg-transparent px-6 py-2.5 text-base font-bold text-destructive transition-[color,background-color,transform] duration-200 ease-out hover:bg-destructive/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive disabled:opacity-60 sm:flex-none">{t('adm.verify.reject')}</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <LoadMore shown={Math.min(visible, sorted.length)} total={sorted.length}
              label={t('common.viewAll')} onMore={() => setVisible((v) => v + 20)} />
          </SectionCard>
          )
        })}
      </div>
    </div>
  )
}
