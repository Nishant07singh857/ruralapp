'use client'

// Admin licence verification queue (pharmacy / doctor / lab).
// Assumed API (Worker B; coordinator to reconcile):
//   GET   /admin/licences?status=PENDING -> { items: LicenceQueueItem[] }
//   PATCH /admin/licences { entityType, entityId, action: 'approve'|'reject', reason? }
// Errors are surfaced verbatim; a failed decision never removes the row.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { SkeletonRows, LoadMore } from './shared'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ErrorState, StatusBadge } from '@/components/app/common/states'
import { BadgeCheck, Check, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { licenceApproveBlockers } from '@/components/app/common/validate'
import { fmtDate } from '@/components/app/common/format-date'

interface LicenceQueueItem {
  entityType: 'pharmacy' | 'doctor' | 'lab'
  entityId: string
  name: string | null
  licenceNumber: string | null
  licenceDocumentUrl: string | null
  licenceExpiryDate: string | null
  verificationStatus: string
  rejectionReason?: string | null
}

function parseItems(data: any): LicenceQueueItem[] {
  const raw: any[] = data?.items ?? data?.licences ?? (Array.isArray(data) ? data : [])
  return raw.map((r) => ({
    entityType: r.entityType ?? r.type,
    entityId: r.entityId ?? r.id,
    name: r.name ?? r.entityName ?? null,
    licenceNumber: r.licenceNumber ?? r.licenseNumber ?? null,
    licenceDocumentUrl: r.licenceDocumentUrl ?? r.documentUrl ?? null,
    licenceExpiryDate: r.licenceExpiryDate ?? r.validUntil ?? null,
    verificationStatus: r.verificationStatus ?? 'PENDING',
    rejectionReason: r.rejectionReason ?? null,
  })).filter((i) => i.entityType && i.entityId)
}

function expiryPill(iso: string | null, t: (k: string, v?: Record<string, string | number>) => string) {
  if (!iso) return null
  const days = Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000)
  if (!Number.isFinite(days)) return null
  if (days < 0) return <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-sm font-bold text-destructive">{t('admin6.licences.expiredDays', { n: Math.abs(days) })}</span>
  if (days <= 30) return <span className="rounded-full bg-sw-lime px-2.5 py-1 text-sm font-bold text-sw-forest-deep">{t('admin6.licences.expiresInDays', { n: days })}</span>
  return <span className="rounded-full bg-sw-mint px-2.5 py-1 text-sm font-bold text-sw-forest">{t('admin6.licences.validDays', { n: days })}</span>
}

export function AdminLicenceQueue() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [items, setItems] = React.useState<LicenceQueueItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reasons, setReasons] = React.useState<Record<string, string>>({})
  const [actingKey, setActingKey] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [visible, setVisible] = React.useState(20)
  const actingRef = React.useRef<string | null>(null)
  // Rejection reasons are long-form work: draft-restore per row (session).
  React.useEffect(() => {
    try {
      const raw = sessionStorage.getItem('admin-licence-reasons')
      if (raw) setReasons(JSON.parse(raw) || {})
    } catch { /* ignore */ }
  }, [])
  React.useEffect(() => {
    try { sessionStorage.setItem('admin-licence-reasons', JSON.stringify(reasons)) } catch { /* ignore */ }
  }, [reasons])

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<any>('/admin/licences?status=PENDING')
      setItems(parseItems(data))
    } catch (e) {
      setError(friendlyError(e, t('admin4.licences.couldNotLoadTheLicenceQueue')))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const decide = async (item: LicenceQueueItem, action: 'approve' | 'reject') => {
    if (actingRef.current) return
    const key = `${item.entityType}:${item.entityId}`
    const reason = (reasons[key] || '').trim()
    if (action === 'reject' && !reason) {
      toast.error(t('lic.reason'))
      return
    }
    if (action === 'approve') {
      const blockers = licenceApproveBlockers({
        licenceNumber: item.licenceNumber,
        documentUrl: item.licenceDocumentUrl,
        expiresAt: item.licenceExpiryDate,
      })
      if (blockers.length > 0) {
        const labels = blockers.map((b) =>
          b === 'number' ? t('lic.number') : b === 'document' ? t('lic.documentUrl') : t('lic.expiry'))
        toast.error(`${t('common.error')}: ${labels.join(', ')}`)
        return
      }
      if (!await confirm(`${item.name || item.entityId} — ${t('lic.approve')}?`)) return
    }
    if (action === 'reject' && !await confirm(`${item.name || item.entityId} — ${t('lic.reject')}?`, { destructive: true })) return
    actingRef.current = key
    setActingKey(key)
    try {
      await api.patch('/admin/licences', {
        entityType: item.entityType,
        entityId: item.entityId,
        action,
        ...(action === 'reject' ? { reason } : {}),
      })
      toast.success(t('lic.decisionSaved'))
      setReasons((r) => { const next = { ...r }; delete next[key]; return next })
      setItems((prev) => prev.filter((i) => !(i.entityType === item.entityType && i.entityId === item.entityId)))
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.licences.licenceDecisionFailed')))
    } finally {
      actingRef.current = null
      setActingKey(null)
    }
  }

  return (
    <SectionCard
      eyebrow={t('adminv2.licences.eyebrow')}
      title={(
        <span className="inline-flex items-center gap-2.5">
          <BadgeCheck className="size-6 shrink-0 text-sw-olive" aria-hidden />
          {t('lic.adminQueue')}
        </span>
      )}
      action={!loading && !error ? (
        <span className="rounded-full bg-sw-forest px-3.5 py-1.5 text-base font-bold tabular-nums text-sw-lime">
          {items.length} {t('admin4.licences.queueLabel')}
        </span>
      ) : undefined}
    >
      {confirmDialog}
        {loading ? (
          <SkeletonRows label={t('common.loading')} rows={3} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyArt kind="shield" title={t('lic.empty')} sub={t('admin6.licences.emptySub')} />
        ) : (
          <div className="space-y-3">
          <Input value={search} onChange={(e) => { setSearch(e.target.value); setVisible(20) }}
            placeholder={t('common.search')} aria-label={t('common.search')} className="rounded-full bg-sw-card text-base" />
          {items.filter((i) => {
            const q = search.trim().toLowerCase()
            return !q || [i.name, i.licenceNumber, i.entityType, i.entityId].filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(q))
          }).length === 0 ? (
            <EmptyArt kind="search" title={t('common.search')}
              action={<Button variant="outline" className="min-h-12" onClick={() => setSearch('')}>{t('v6.doc.common.clearSearch')}</Button>} />
          ) : null}
          {items.filter((i) => {
            const q = search.trim().toLowerCase()
            return !q || [i.name, i.licenceNumber, i.entityType, i.entityId].filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(q))
          }).slice(0, visible).map((item) => {
            const key = `${item.entityType}:${item.entityId}`
            const acting = actingKey === key
            return (
              <div key={key} className="space-y-3 rounded-card border border-sw-hairline bg-sw-card p-4 transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)] sm:p-5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="break-words text-lg font-bold text-sw-forest">{item.name || item.entityId}</div>
                    <div className="text-sm text-sw-muted capitalize">
                      {item.entityType}
                      {item.licenceNumber ? ` • ${t('lic.number')}: ${item.licenceNumber}` : ''}
                      {item.licenceExpiryDate
                        ? ` • ${t('lic.expiry')}: ${fmtDate(item.licenceExpiryDate)}`
                        : ''}
                    </div>
                    {!item.licenceNumber ? <div className="text-base font-bold text-destructive">{t('lic.number')}: —</div> : null}
                    {!item.licenceExpiryDate ? <div className="text-base font-bold text-destructive">{t('lic.expiry')}: —</div> : null}
                    {!item.licenceDocumentUrl ? <div className="text-base font-bold text-destructive">{t('lic.documentUrl')}: —</div> : null}
                    {item.licenceDocumentUrl && /^https?:\/\//i.test(item.licenceDocumentUrl) && (
                      <a
                        href={item.licenceDocumentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-12 items-center text-base font-bold text-sw-forest underline underline-offset-4"
                      >
                        {t('lic.documentUrl')} ↗
                      </a>
                    )}
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <StatusBadge status={item.verificationStatus} label={t(`lic.status.${item.verificationStatus}`)} />
                    {expiryPill(item.licenceExpiryDate, t)}
                  </span>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 basis-52 space-y-1.5">
                    <Label htmlFor={`lic-reason-${key}`} className="text-sm">{t('lic.reason')}</Label>
                    <Input
                      id={`lic-reason-${key}`}
                      value={reasons[key] || ''}
                      onChange={(e) => setReasons((r) => ({ ...r, [key]: e.target.value }))}
                      className="text-base"
                    />
                  </div>
                  <div className="flex flex-1 gap-6 sm:flex-none">
                    <Button className="min-h-12 flex-1 sm:flex-none" disabled={actingKey !== null || licenceApproveBlockers({ licenceNumber: item.licenceNumber, documentUrl: item.licenceDocumentUrl, expiresAt: item.licenceExpiryDate }).length > 0} onClick={() => decide(item, 'approve')}>
                      {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      {t('lic.approve')}
                    </Button>
                    <Button variant="outline" className="min-h-12 flex-1 border-destructive/50 bg-transparent text-destructive hover:bg-destructive/10 sm:flex-none" disabled={actingKey !== null} onClick={() => decide(item, 'reject')}>
                      {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                      {t('lic.reject')}
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
          <LoadMore shown={Math.min(visible, items.length)} total={items.length}
            label={t('common.viewAll')} onMore={() => setVisible((v) => v + 20)} />
          </div>
        )}
    </SectionCard>
  )
}
