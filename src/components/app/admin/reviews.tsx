'use client'

// Admin review moderation queue (90-day, partition C): pending
// (abuse-flagged) verified reviews first, approve/hide/reject actions
// hitting PATCH /api/v1/admin/reviews/[id].

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Star, RefreshCw, CheckCircle2, EyeOff, Ban, ShieldAlert } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'

interface AdminReview {
  id: string
  rating: number
  title: string | null
  comment: string | null
  targetType: string
  targetId: string
  orderId: string | null
  hidden: boolean
  verified?: boolean
  moderationStatus?: string
  flags?: string[]
  createdAt: string
  user: { name: string; email: string } | null
}

const FILTERS = [
  { key: 'PENDING_REVIEW', labelKey: 'admin4.reviews.filterPending' },
  { key: 'APPROVED', labelKey: 'admin4.reviews.filterApproved' },
  { key: 'HIDDEN', labelKey: 'admin4.reviews.filterHidden' },
  { key: 'REJECTED', labelKey: 'admin4.reviews.filterRejected' },
  { key: '', labelKey: 'admin4.reviews.filterAll' },
] as const

export function AdminReviews() {
  const t = useT()
  const [filter, setFilter] = React.useState<string>('PENDING_REVIEW')
  const [items, setItems] = React.useState<AdminReview[]>([])
  const [pendingCount, setPendingCount] = React.useState<number | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const qs = filter ? `?moderationStatus=${filter}` : ''
      const data = await api.get<{ items: AdminReview[]; pendingCount: number | null }>(`/admin/reviews${qs}`)
      setItems(data.items || [])
      setPendingCount(data.pendingCount)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [filter])

  React.useEffect(() => {
    load()
  }, [load])

  const act = async (id: string, action: 'APPROVE' | 'HIDE' | 'REJECT') => {
    setBusyId(id)
    try {
      await api.patch(`/admin/reviews/${id}`, { action })
      toast.success(t('admin4.reviews.actionDone', { action }))
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[1.75rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.reviews.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[34px] font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-4xl">
            {t('review.admin.title')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.reviews.verifiedReviewsFlaggedByAbuseScreening')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-5xl font-bold tabular-nums tracking-tight text-sw-forest">{pendingCount ?? items.length}</span><span className="text-lg text-sw-muted">{t('admin4.reviews.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="size-5" aria-hidden="true" /><span className="hidden sm:inline">{t('common.refresh')}</span></Button>
      </section>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f.key || 'all'}
            size="sm"
            className="min-h-12"
            aria-pressed={filter === f.key}
            variant={filter === f.key ? 'default' : 'outline'}
            onClick={() => setFilter(f.key)}
          >
            {t(f.labelKey)}
          </Button>
        ))}
      </div>

      {loading ? (
        <LoadingState message={t('admin4.reviews.loadingReviews')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState icon={CheckCircle2} title={t('admin4.reviews.nothingHere')} message={t('admin4.reviews.noReviewsInThisState')} />
      ) : (
        <div className="space-y-3">
          {items.map((r) => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1" role="img" aria-label={`${r.rating}/5`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        aria-hidden="true"
                        className={`size-5 ${n <= r.rating ? 'fill-sw-lime text-sw-olive' : 'text-sw-hairline'}`}
                      />
                    ))}
                    <span className="ms-1 text-base font-bold tabular-nums text-sw-forest">{r.rating}/5</span>
                  </span>
                  <Badge variant="outline" className="text-[13px]">{r.targetType}</Badge>
                  {r.verified && (
                    <Badge variant="outline" className="text-[13px] text-sw-forest bg-sw-mint border-sw-hairline">{t('lic.status.APPROVED')}</Badge>
                  )}
                  {(r.flags || []).map((flag) => (
                    <Badge key={flag} variant="outline" className="text-[13px] text-destructive bg-destructive/10 border-destructive/40">
                      <ShieldAlert className="h-3 w-3 me-1" /> {flag}
                    </Badge>
                  ))}
                  <span className="text-[13px] font-normal text-sw-muted">
                    {r.user?.name || t('role.PATIENT')} · {new Date(r.createdAt).toLocaleString()}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.title && <div className="font-medium text-base">{r.title}</div>}
                {r.comment && <p className="whitespace-pre-wrap break-words text-base leading-relaxed text-sw-ink">{r.comment}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="min-h-12 flex-1 sm:flex-none" disabled={busyId === r.id} onClick={() => act(r.id, 'APPROVE')}>
                    <CheckCircle2 className="size-5" aria-hidden="true" />{t('admin.approve')}</Button>
                  <Button size="sm" variant="outline" className="min-h-12 flex-1 sm:flex-none" disabled={busyId === r.id} onClick={() => act(r.id, 'HIDE')}>
                    <EyeOff className="size-5" aria-hidden="true" />{t('review.hide')}</Button>
                  <Button size="sm" variant="destructive" className="min-h-12 flex-1 sm:flex-none" disabled={busyId === r.id} onClick={() => act(r.id, 'REJECT')}>
                    <Ban className="size-5" aria-hidden="true" />{t('admin.reject')}</Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
