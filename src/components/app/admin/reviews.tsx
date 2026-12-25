'use client'

// Admin review moderation queue (90-day, partition C): pending
// (abuse-flagged) verified reviews first, approve/hide/reject actions
// hitting PATCH /api/v1/admin/reviews/[id].

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Star, RefreshCw, CheckCircle2, EyeOff, Ban, ShieldAlert, Search } from 'lucide-react'
import { ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, SkeletonRows, AgePill, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/design/segmented'
import { EmptyArt } from '@/components/design/empty-art'
import { ProgressRing } from '@/components/design/progress-ring'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtNumber } from '@/components/app/common/format-date'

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
  const { confirm, confirmDialog } = useConfirm()
  const [filter, setFilter] = React.useState<string>('PENDING_REVIEW')
  const [items, setItems] = React.useState<AdminReview[]>([])
  const [pendingCount, setPendingCount] = React.useState<number | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [visible, setVisible] = React.useState(30)
  const seqRef = React.useRef(0)
  const busyRef = React.useRef<string | null>(null)

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    setError(null)
    try {
      const qs = filter ? `?moderationStatus=${filter}` : ''
      const data = await api.get<{ items: AdminReview[]; pendingCount: number | null }>(`/admin/reviews${qs}`)
      if (seq !== seqRef.current) return
      setItems(safeArr<AdminReview>(data?.items).filter((r) => r && r.id).map((r) => ({
        ...r,
        rating: Math.min(5, Math.max(0, safeNum(r.rating))),
        targetType: r.targetType || '—',
        flags: safeArr<string>(r.flags).filter(Boolean),
      })))
      setPendingCount(data?.pendingCount == null ? null : safeNum(data.pendingCount))
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(friendlyError(e))
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [filter])

  React.useEffect(() => {
    load()
  }, [load])

  const act = async (id: string, action: 'APPROVE' | 'HIDE' | 'REJECT', who = '') => {
    if (busyRef.current) return
    const actionLabel = action === 'APPROVE' ? t('admin.approve') : action === 'HIDE' ? t('review.hide') : t('admin.reject')
    if (action !== 'APPROVE' && !(await confirm(`${actionLabel}: ${who}?`, { destructive: true }))) return
    busyRef.current = id
    setBusyId(id)
    try {
      await api.patch(`/admin/reviews/${id}`, { action })
      toast.success(t('admin4.reviews.actionDone', { action: actionLabel }))
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      busyRef.current = null
      setBusyId(null)
    }
  }

  const filtered = items.filter((r) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [r.title, r.comment, r.user?.name, r.user?.email, r.targetType, r.targetId]
      .filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
  })
  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      {confirmDialog}
      <AdminHero
        eyebrow={t('admin4.reviews.eyebrow')}
        title={t('review.admin.title')}
        sub={t('admin4.reviews.verifiedReviewsFlaggedByAbuseScreening')}
        value={fmtNumber((pendingCount ?? 0))}
        valueLabel={t('admin6.reviews.pendingLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'size-5 motion-safe:animate-spin' : 'size-5'} aria-hidden="true" /><span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="flex flex-wrap items-center gap-x-10 gap-y-5">
          <div className="grid flex-1 grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-3">
            <HeroStat label={t('admin6.reviews.pendingLabel')} value={pendingCount ?? '—'} />
            <HeroStat label={t('admin6.reviews.showingLabel')} value={items.length} />
            <HeroStat label={t('admin6.reviews.avgRating')} value={items.length > 0 ? (items.reduce((a, r) => a + r.rating, 0) / items.length).toFixed(1) : '—'} sub={items.length > 0 ? t('admin6.reviews.flaggedCount', { n: items.filter((r) => (r.flags || []).length > 0).length }) : undefined} />
          </div>
          {items.length > 0 && (
            <ProgressRing value={(items.reduce((a, r) => a + r.rating, 0) / items.length / 5) * 100} size={84} tone="lime" label={(items.reduce((a, r) => a + r.rating, 0) / items.length).toFixed(1)} />
          )}
        </div>
      </AdminHero>

      <div className="relative min-w-0">
        <Search className="absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-sw-muted" aria-hidden="true" />
        <Input value={search} onChange={(e) => { setSearch(e.target.value); setVisible(30) }}
          placeholder={t('common.search')} aria-label={t('common.search')}
          className="rounded-full bg-sw-card ps-11 text-base" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-72">
          <Segmented
            ariaLabel={t('review.admin.title')}
            value={filter}
            onChange={(v) => { setFilter(v); setVisible(30) }}
            options={FILTERS.map((f) => ({
              value: f.key,
              label: t(f.labelKey),
              badge: f.key === 'PENDING_REVIEW' ? (pendingCount ?? undefined) : undefined,
            }))}
          />
        </div>
      </div>

      {error && items.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {loading && items.length === 0 ? (
        <SkeletonRows label={t('admin4.reviews.loadingReviews')} rows={4} />
      ) : error && items.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt kind={search ? 'search' : 'shield'} title={t('admin4.reviews.nothingHere')} sub={t('admin4.reviews.noReviewsInThisState')}
          action={search ? (
            <Button variant="outline" className="min-h-12" onClick={() => setSearch('')}>{t('v6.doc.common.clearSearch')}</Button>
          ) : undefined} />
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, visible).map((r) => (
            <Card key={r.id} className="transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)]">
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
                  <Badge variant="outline" className="text-sm">{r.targetType}</Badge>
                  {r.verified && (
                    <Badge variant="outline" className="text-sm text-sw-forest bg-sw-mint border-sw-hairline">{t('lic.status.APPROVED')}</Badge>
                  )}
                  {(r.flags || []).map((flag) => (
                    <Badge key={flag} variant="outline" className="text-sm text-destructive bg-destructive/10 border-destructive/40">
                      <ShieldAlert className="h-3 w-3 me-1" /> {flag}
                    </Badge>
                  ))}
                  <span className="flex flex-wrap items-center gap-2 text-sm font-normal text-sw-muted">
                    {r.user?.name || t('role.PATIENT')} · {fmtDateTime(r.createdAt)}
                    <AgePill iso={r.createdAt} t={t} />
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.title && <div className="font-medium text-base">{r.title}</div>}
                {r.comment && <p className="whitespace-pre-wrap break-words text-base leading-relaxed text-sw-ink">{r.comment}</p>}
                <div className="flex flex-wrap gap-2">
                  {(r as any).moderationStatus !== 'APPROVED' && <Button size="sm" className="min-h-12 flex-1 sm:flex-none" disabled={busyId !== null} onClick={() => act(r.id, 'APPROVE')}>
                    <CheckCircle2 className="size-5" aria-hidden="true" />{t('admin.approve')}</Button>}
                  <Button size="sm" variant="outline" className="min-h-12 flex-1 sm:flex-none" disabled={busyId !== null} onClick={() => act(r.id, 'HIDE', r.user?.name || '')}>
                    <EyeOff className="size-5" aria-hidden="true" />{t('review.hide')}</Button>
                  <Button size="sm" variant="destructive" className="min-h-12 flex-1 sm:flex-none" disabled={busyId !== null} onClick={() => act(r.id, 'REJECT', r.user?.name || '')}>
                    <Ban className="size-5" aria-hidden="true" />{t('admin.reject')}</Button>
                </div>
              </CardContent>
            </Card>
          ))}
          <LoadMore shown={Math.min(visible, filtered.length)} total={filtered.length}
            label={t('common.viewAll')} onMore={() => setVisible((v) => v + 30)} />
        </div>
      )}
    </div>
  )
}
