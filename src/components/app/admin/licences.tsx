'use client'

// Admin licence verification queue (pharmacy / doctor / lab).
// Assumed API (Worker B; coordinator to reconcile):
//   GET   /admin/licences?status=PENDING -> { items: LicenceQueueItem[] }
//   PATCH /admin/licences { entityType, entityId, action: 'approve'|'reject', reason? }
// Errors are surfaced verbatim; a failed decision never removes the row.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/app/common/states'
import { BadgeCheck, Check, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'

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

export function AdminLicenceQueue() {
  const t = useT()
  const [items, setItems] = React.useState<LicenceQueueItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reasons, setReasons] = React.useState<Record<string, string>>({})
  const [actingKey, setActingKey] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<any>('/admin/licences?status=PENDING')
      setItems(parseItems(data))
    } catch (e: any) {
      setError(e?.message || t('admin4.licences.couldNotLoadTheLicenceQueue'))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const decide = async (item: LicenceQueueItem, action: 'approve' | 'reject') => {
    const key = `${item.entityType}:${item.entityId}`
    const reason = (reasons[key] || '').trim()
    if (action === 'reject' && !reason) {
      toast.error(t('lic.reason'))
      return
    }
    setActingKey(key)
    try {
      await api.patch('/admin/licences', {
        entityType: item.entityType,
        entityId: item.entityId,
        action,
        ...(action === 'reject' ? { reason } : {}),
      })
      toast.success(t('lic.decisionSaved'))
      setItems((prev) => prev.filter((i) => !(i.entityType === item.entityType && i.entityId === item.entityId)))
    } catch (e: any) {
      toast.error(e?.message || t('admin4.licences.licenceDecisionFailed'))
    } finally {
      setActingKey(null)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <Eyebrow>{t('adminv2.licences.eyebrow')}</Eyebrow>
        <CardTitle className="mt-1 flex flex-wrap items-center gap-3 text-xl font-medium tracking-tight text-sw-forest">
          <BadgeCheck className="h-5 w-5 text-sw-olive" aria-hidden />
          {t('lic.adminQueue')}
          {!loading && !error && (
            <span className="flex items-baseline gap-2">
              <span className="text-4xl font-medium tabular-nums tracking-tight text-sw-forest">{items.length}</span>
              <span className="text-base font-normal text-sw-muted">{t('admin4.licences.queueLabel')}</span>
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <LoadingState message={t('common.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState icon={BadgeCheck} title={t('lic.empty')} />
        ) : (
          items.map((item) => {
            const key = `${item.entityType}:${item.entityId}`
            const acting = actingKey === key
            return (
              <div key={key} className="space-y-3 rounded-[1.25rem] border border-sw-hairline p-4 transition-colors hover:border-sw-olive/60 sm:p-5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="break-words text-lg font-semibold text-sw-forest">{item.name || item.entityId}</div>
                    <div className="text-[13px] text-sw-muted capitalize">
                      {item.entityType}
                      {item.licenceNumber ? ` • ${t('lic.number')}: ${item.licenceNumber}` : ''}
                      {item.licenceExpiryDate
                        ? ` • ${t('lic.expiry')}: ${new Date(item.licenceExpiryDate).toLocaleDateString()}`
                        : ''}
                    </div>
                    {item.licenceDocumentUrl && (
                      <a
                        href={item.licenceDocumentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-12 items-center text-base font-semibold text-sw-forest underline underline-offset-4"
                      >
                        {t('lic.documentUrl')} ↗
                      </a>
                    )}
                  </div>
                  <StatusBadge status={item.verificationStatus} label={t(`lic.status.${item.verificationStatus}`)} />
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 basis-52 space-y-1.5">
                    <Label htmlFor={`lic-reason-${key}`} className="text-[13px]">{t('lic.reason')}</Label>
                    <Input
                      id={`lic-reason-${key}`}
                      value={reasons[key] || ''}
                      onChange={(e) => setReasons((r) => ({ ...r, [key]: e.target.value }))}
                      className="text-base"
                    />
                  </div>
                  <Button className="min-h-12 flex-1 sm:flex-none" disabled={acting} onClick={() => decide(item, 'approve')}>
                    {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {t('lic.approve')}
                  </Button>
                  <Button variant="outline" className="min-h-12 flex-1 border-destructive/40 text-destructive hover:bg-destructive/10 sm:flex-none" disabled={acting} onClick={() => decide(item, 'reject')}>
                    {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                    {t('lic.reject')}
                  </Button>
                </div>
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
