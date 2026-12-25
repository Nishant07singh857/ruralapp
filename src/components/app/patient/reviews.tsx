'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { ErrorState, LoadingState } from '@/components/design/states'
import { Star, Pencil, Trash2, RefreshCw } from 'lucide-react'
import { Freshness } from '@/components/app/common/states'
import { toast } from 'sonner'
import { EmptyArt, StatHero, fmtRating, tOr, useInFlightGuard, ListSearch, SortSelect, ShowMore, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

const TARGET_TYPES = ['PHARMACY', 'DOCTOR', 'DELIVERY', 'LAB'] as const
type TargetType = typeof TARGET_TYPES[number]

interface Review {
  id: string
  userId: string
  rating: number
  title: string | null
  comment: string | null
  targetType: string
  targetId: string
  orderId: string | null
  moderated: boolean
  hidden: boolean
  createdAt: string
}

interface DeliveredOrder {
  id: string
  orderCode: string
  status: string
  pharmacy: { id: string; name: string }
  delivery: { partnerId: string | null; partnerName: string | null } | null
}

// ---------------- Star rating ----------------
// Lime fill with an olive edge so the stars stay legible on white/cream.
function StarPicker({
  value, onChange, disabled,
}: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const t = useT()
  const [hover, setHover] = React.useState(0)
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label={t('pat2.reviews.ratingLabel')}>
      {[1, 2, 3, 4, 5].map((n) => {
        const active = (hover || value) >= n
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            aria-label={t('pat2.reviews.starLabel', { count: n })}
            role="radio"
            aria-checked={value === n}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            onClick={() => onChange(n)}
            className="flex size-12 items-center justify-center rounded-full transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 motion-safe:active:scale-[0.99]"
          >
            <Star
              aria-hidden="true"
              className={`size-7 transition-colors ${active ? 'fill-sw-lime text-sw-forest' : 'text-sw-muted/50'}`}
            />
          </button>
        )
      })}
    </div>
  )
}

function StarDisplay({ value, size = 18 }: { value: number; size?: number }) {
  const t = useT()
  return (
    <div
      className="inline-flex items-center gap-0.5"
      role="img"
      aria-label={t('pat2.reviews.ratingOf', { value })}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          style={{ height: size, width: size }}
          className={`${n <= Math.round(value) ? 'fill-sw-lime text-sw-olive' : 'text-sw-olive/30'}`}
        />
      ))}
    </div>
  )
}

// ---------------- Review card ----------------
function ReviewCard({
  review, onEdit, onDelete, t,
}: {
  review: Review
  onEdit: () => void
  onDelete: () => void
  t: (k: string) => string
}) {
  return (
    <Card className="p-card p-rise">
      <CardContent className="space-y-3 px-5 sm:px-6">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">
                {t(`review.type.${review.targetType}`)}
              </Badge>
              {review.hidden && (
                <Badge variant="outline" className="border-destructive/50 bg-destructive/10 text-destructive">
                  {t('review.hidden')}
                </Badge>
              )}
              {review.moderated && (
                <Badge variant="sticker">
                  {t('review.moderated')}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <StarDisplay value={review.rating} />
              <span className="text-base font-semibold text-sw-forest tabular-nums">{review.rating}.0</span>
            </div>
            {review.title && (
              <p className="text-lg font-semibold text-sw-forest">{review.title}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onEdit}
              aria-label={t('review.edit')}
              className="rounded-full"
            >
              <Pencil className="size-5" aria-hidden="true" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onDelete}
              aria-label={t('review.delete')}
              className="rounded-full hover:bg-destructive/10"
            >
              <Trash2 className="size-5 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        </div>
        {review.comment && (
          <p className="line-clamp-4 text-base leading-relaxed whitespace-pre-wrap text-sw-muted">
            {review.comment}
          </p>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
          <Freshness updatedAt={review.createdAt} />
          <span>{t('review.byYou')}</span>
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------- Main view ----------------
export function ReviewsView() {
  const t = useT()
  const guard = useInFlightGuard()
  const session = useAppStore((s) => s.session)

  const [reviews, setReviews] = React.useState<Review[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Review | null>(null)
  const [deleteId, setDeleteId] = React.useState<string | null>(null)

  // Form state
  const [targetType, setTargetType] = React.useState<TargetType>('PHARMACY')
  const [targetId, setTargetId] = React.useState<string>('')
  const [rating, setRating] = React.useState(5)
  const [title, setTitle] = React.useState('')
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  // Verified reviews only: the picker is the patient's own DELIVERED
  // orders; target is that order's pharmacy or delivery partner.
  const [deliveredOrders, setDeliveredOrders] = React.useState<DeliveredOrder[]>([])
  const [orderId, setOrderId] = React.useState<string>('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Review[] }>('/reviews?mine=1')
      setReviews(data.items || [])
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadGrantees = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: DeliveredOrder[] }>('/orders')
      setDeliveredOrders((data.items || []).filter((o) => o.status === 'DELIVERED'))
    } catch {
      // Fetch fail par khaali list jhoothi hogi — batao, purani rakho.
      toast.error(t('common.error'))
    }
  }, [])

  React.useEffect(() => { load(); loadGrantees() }, [load, loadGrantees])

  const resetForm = () => {
    setTargetType('PHARMACY')
    setTargetId('')
    setOrderId('')
    setRating(5)
    setTitle('')
    setComment('')
    setEditing(null)
  }

  const openWrite = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEdit = (r: Review) => {
    setEditing(r)
    setTargetType(r.targetType as TargetType)
    setTargetId(r.targetId)
    setOrderId(r.orderId || '')
    setRating(r.rating)
    setTitle(r.title || '')
    setComment(r.comment || '')
    setDialogOpen(true)
  }

  const submit = async () => {
    const selectedOrder = deliveredOrders.find((o) => o.id === orderId)
    const effectiveTargetId = editing
      ? targetId
      : targetType === 'DELIVERY'
        ? selectedOrder?.delivery?.partnerId || ''
        : selectedOrder?.pharmacy?.id || ''
    const effectiveOrderId = editing ? editing.orderId || orderId : orderId
    if (!effectiveOrderId || !effectiveTargetId) {
      toast.error(t('pat2.reviews.pickOrder'))
      return
    }
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      if (editing) {
        // Delete + create new (PATCH is admin moderation only). If the
        // create fails after the delete, restore the original review
        // so an edit never silently destroys it.
        const original = editing
        await api.del(`/reviews/${original.id}`)
        try {
          await api.post('/reviews', {
            targetType, targetId: effectiveTargetId, rating,
            title: title || undefined, comment: comment || undefined,
            orderId: effectiveOrderId,
          })
        } catch (createError) {
          await api.post('/reviews', {
            targetType: original.targetType, targetId: original.targetId,
            rating: original.rating,
            title: original.title || undefined,
            comment: original.comment || undefined,
            orderId: original.orderId || effectiveOrderId,
          }).catch(() => undefined)
          throw createError
        }
        toast.success(t('review.updated'))
      } else {
        const res = await api.post<{ moderationStatus: string }>('/reviews', {
          targetType, targetId: effectiveTargetId, rating,
          title: title || undefined, comment: comment || undefined,
          orderId: effectiveOrderId,
        })
        toast.success(
          res.moderationStatus === 'PENDING_REVIEW'
            ? t('pat2.reviews.pendingCheck')
            : t('review.created'),
        )
      }
      setDialogOpen(false)
      resetForm()
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  const [deleting, setDeleting] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState('newest')
  const visible = useVisibleCount(12, `${search}|${sort}`)
  const confirmDelete = async () => {
    if (!deleteId) return
    if (!guard.tryStart('delete')) return
    setDeleting(true)
    try {
      await api.del(`/reviews/${deleteId}`)
      toast.success(t('review.deleted'))
      setDeleteId(null)
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('delete'); setDeleting(false)
    }
  }

  const selectedOrder = deliveredOrders.find((o) => o.id === orderId)

  if (loading && reviews.length === 0) return <LoadingState label={t('common.loading')} />
  if (error && reviews.length === 0) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  const validRatings = reviews.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n) && n > 0)
  const avgRating = validRatings.length ? validRatings.reduce((a, b) => a + b, 0) / validRatings.length : 0
  const filtered = reviews
    .filter((r) => {
      const q = search.trim().toLowerCase()
      return !q || `${r.title || ''} ${r.comment || ''} ${r.targetType || ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'highest'
      ? (Number(b.rating) || 0) - (Number(a.rating) || 0)
      : sort === 'lowest'
        ? (Number(a.rating) || 0) - (Number(b.rating) || 0)
        : String(b.createdAt || '').localeCompare(String(a.createdAt || '')))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <Eyebrow>{t('pat2.reviews.eyebrow')}</Eyebrow>
          <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
            {t('review.title')}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
            {t('review.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="size-5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('pat.refresh')}</span>
          </Button>
          <ArrowButton onClick={openWrite} className="w-full justify-between sm:w-auto">
            {t('review.write')}
          </ArrowButton>
        </div>
      </header>

      {error && reviews.length > 0 ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>{t('common.retry')}</Button>
        </p>
      ) : null}
      {reviews.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch value={search} onChange={setSearch}
            placeholder={tOr(t, 'pat2.reviews.search', 'Search reviews')}
            label={tOr(t, 'pat2.reviews.search', 'Search reviews')} />
          <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
            options={[
              { value: 'newest', label: tOr(t, 'pat2.common.sortNewest', 'Newest first') },
              { value: 'highest', label: tOr(t, 'pat2.reviews.sortHighest', 'Highest rated') },
              { value: 'lowest', label: tOr(t, 'pat2.reviews.sortLowest', 'Lowest rated') },
            ]} />
        </div>
      ) : null}
      {reviews.length === 0 ? (
        <EmptyArt kind="heart"
         
          title={t('review.empty')}
          sub={t('review.subtitle')}
          action={
            <ArrowButton onClick={openWrite}>
              {t('review.write')}
            </ArrowButton>
          }
        />
      ) : (
        <>
        <StatHero
          label={t('review.title')}
          value={fmtRating(avgRating)}
          sub={t('pat2.doctors.reviewCount', { count: reviews.length })}
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.slice(0, visible.count).map((r) => (
            <ReviewCard
              key={r.id}
              review={r}
              t={t}
              onEdit={() => openEdit(r)}
              onDelete={() => setDeleteId(r.id)}
            />
          ))}
        </div>
        </>
      )}
      {reviews.length > 0 && filtered.length === 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
      ) : null}
      <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />

      {/* Write / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (submitting) return; setDialogOpen(o); if (!o) resetForm() }}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-md">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest pe-12">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
                <Star className="size-5 fill-sw-forest" aria-hidden="true" />
              </span>
              {editing ? t('review.edit') : t('review.write')}
            </DialogTitle>
            <DialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pat.reviewHow')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Verified review: pick a delivered order, then who to rate */}
            {editing ? (
              <p className="rounded-card bg-sw-sage px-4 py-3 text-base text-sw-muted">
                {t('pat2.reviews.editingVerified', { type: t(`review.type.${targetType}`) })}
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="review-order">{t('pat.deliveredOrder')}</Label>
                  {deliveredOrders.length === 0 ? (
                    <p className="rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-muted">
                      {t('pat2.reviews.noDelivered')}
                    </p>
                  ) : (
                    <Select value={orderId} onValueChange={setOrderId}>
                      <SelectTrigger id="review-order" className="w-full rounded-full">
                        <SelectValue placeholder={t('pat2.reviews.selectOrder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {deliveredOrders.map((o) => (
                          <SelectItem key={o.id} value={o.id}>
                            {o.orderCode} · {o.pharmacy?.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="review-target-type">{t('review.targetType')}</Label>
                  <Select value={targetType} onValueChange={(v) => setTargetType(v as TargetType)}>
                    <SelectTrigger id="review-target-type" className="w-full rounded-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PHARMACY">
                        {t('review.type.PHARMACY')}{selectedOrder ? ` · ${selectedOrder.pharmacy?.name}` : ''}
                      </SelectItem>
                      <SelectItem value="DELIVERY" disabled={!selectedOrder?.delivery?.partnerId}>
                        {t('review.type.DELIVERY')}
                        {selectedOrder?.delivery?.partnerName ? ` · ${selectedOrder.delivery.partnerName}` : ''}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="ps-1 text-base leading-relaxed text-sw-muted">
                    {t('pat2.reviews.doctorLabNote')}
                  </p>
                </div>
              </>
            )}

            {/* Rating */}
            <div className="space-y-2">
              <p className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink">{t('review.rating')}</p>
              <div className="rounded-card bg-sw-sage px-3 py-2">
                <StarPicker value={rating} onChange={setRating} />
              </div>
            </div>

            {/* Title */}
            <div className="space-y-2">
              <Label htmlFor="review-title">{t('review.titleField')}</Label>
              <Input
                id="review-title"
                placeholder={t('review.titleField')}
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            {/* Comment */}
            <div className="space-y-2">
              <Label htmlFor="review-comment">{t('review.comment')}</Label>
              <Textarea
                id="review-comment"
                placeholder={t('review.comment')}
                rows={4}
                maxLength={2000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="rounded-card"
              />
            </div>
          </div>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => { setDialogOpen(false); resetForm() }}>
              {t('common.cancel')}
            </Button>
            <ArrowButton
              onClick={submit}
              disabled={submitting || (!editing && !orderId)}
              className="justify-between sm:justify-center"
            >
              {submitting ? t('common.loading') : t('review.submit')}
            </ArrowButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && !deleting && setDeleteId(null)}>
        <AlertDialogContent className="rounded-card max-h-[90dvh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-medium tracking-tight text-sw-forest">
              {t('review.delete')}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pat.deleteReviewConfirm')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <AlertDialogCancel className="min-h-12 rounded-full px-6 text-base">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleting}
              className="min-h-12 rounded-full bg-destructive px-6 text-base font-semibold text-destructive-foreground hover:opacity-90"
            >
              <Trash2 className="size-5" aria-hidden="true" />
              {t('review.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Footer notice */}
      <p className="text-sm text-sw-muted">
        {session ? `${t('pat2.reviews.loggedIn', { name: session.name })} ` : ''}
        {t('pat2.reviews.footer')}
      </p>
    </div>
  )
}

// Re-export StarDisplay so other views can use it
export { StarDisplay, StarPicker }
