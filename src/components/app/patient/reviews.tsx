'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { Star, Pencil, Trash2, PlusCircle, Star as StarIcon, RefreshCw } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState, Freshness } from '@/components/app/common/states'
import { toast } from 'sonner'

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
function StarPicker({
  value, onChange, disabled,
}: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const [hover, setHover] = React.useState(0)
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => {
        const active = (hover || value) >= n
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            aria-label={`${n} star`}
            role="radio"
            aria-checked={value === n}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            onClick={() => onChange(n)}
            className="p-0.5 disabled:cursor-not-allowed"
          >
            <Star
              className={`h-6 w-6 transition-colors ${active ? 'fill-[#D9A441] text-[#D9A441]' : 'text-muted-foreground/40 hover:text-[#D9A441]'}`}
            />
          </button>
        )
      })}
    </div>
  )
}

function StarDisplay({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <div className="inline-flex items-center gap-0.5" aria-label={`Rating ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          style={{ height: size, width: size }}
          className={`${n <= Math.round(value) ? 'fill-[#D9A441] text-[#D9A441]' : 'text-muted-foreground/30'}`}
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
    <Card>
      <CardContent className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-[13px] bg-muted/40 capitalize">
                {t(`review.type.${review.targetType}`)}
              </Badge>
              <StarDisplay value={review.rating} />
              <span className="text-xs text-muted-foreground">{review.rating}.0</span>
              {review.hidden && (
                <Badge variant="outline" className="text-[13px] text-destructive bg-destructive/10 border-destructive/40">
                  {t('review.hidden')}
                </Badge>
              )}
              {review.moderated && (
                <Badge variant="outline" className="text-[13px] text-warning bg-secondary border-border">
                  {t('review.moderated')}
                </Badge>
              )}
            </div>
            {review.title && <div className="font-medium mt-1.5">{review.title}</div>}
          </div>
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" onClick={onEdit} aria-label={t('review.edit')}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" onClick={onDelete} aria-label={t('review.delete')}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        </div>
        {review.comment && (
          <p className="text-sm text-muted-foreground line-clamp-4 whitespace-pre-wrap">{review.comment}</p>
        )}
        <div className="flex items-center justify-between text-[13px] text-muted-foreground pt-1 border-t border-border/40">
          <Freshness updatedAt={review.createdAt} />
          <span className="capitalize">{t('review.byYou')}</span>
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------- Main view ----------------
export function ReviewsView() {
  const t = useT()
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
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadGrantees = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: DeliveredOrder[] }>('/orders')
      setDeliveredOrders((data.items || []).filter((o) => o.status === 'DELIVERED'))
    } catch {
      setDeliveredOrders([])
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
      toast.error('Pick a delivered order to review')
      return
    }
    setSubmitting(true)
    try {
      if (editing) {
        // Delete + create new (since no PATCH-for-own endpoint)
        await api.del(`/reviews/${editing.id}`)
        await api.post('/reviews', {
          targetType, targetId: effectiveTargetId, rating,
          title: title || undefined, comment: comment || undefined,
          orderId: effectiveOrderId,
        })
        toast.success(t('review.updated'))
      } else {
        const res = await api.post<{ moderationStatus: string }>('/reviews', {
          targetType, targetId: effectiveTargetId, rating,
          title: title || undefined, comment: comment || undefined,
          orderId: effectiveOrderId,
        })
        toast.success(
          res.moderationStatus === 'PENDING_REVIEW'
            ? 'Review submitted — it will appear after a quick check.'
            : t('review.created'),
        )
      }
      setDialogOpen(false)
      resetForm()
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteId) return
    try {
      await api.del(`/reviews/${deleteId}`)
      toast.success(t('review.deleted'))
      setDeleteId(null)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  const selectedOrder = deliveredOrders.find((o) => o.id === orderId)

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <StarIcon className="h-5 w-5 text-[#D9A441]" />
            {t('review.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('review.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('pat.refresh')}</span>
          </Button>
          <Button size="sm" onClick={openWrite}>
            <PlusCircle className="h-4 w-4" />
            {t('review.write')}
          </Button>
        </div>
      </div>

      {reviews.length === 0 ? (
        <EmptyState
          icon={StarIcon}
          title={t('review.empty')}
          message={t('review.subtitle')}
          actionLabel={t('review.write')}
          onAction={openWrite}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {reviews.map((r) => (
            <ReviewCard
              key={r.id}
              review={r}
              t={t}
              onEdit={() => openEdit(r)}
              onDelete={() => setDeleteId(r.id)}
            />
          ))}
        </div>
      )}

      {/* Write / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { setDialogOpen(o); if (!o) resetForm() }}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <StarIcon className="h-5 w-5 text-[#D9A441]" />
              {editing ? t('review.edit') : t('review.write')}
            </DialogTitle>
            <DialogDescription>{t('review.subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {/* Verified review: pick a delivered order, then who to rate */}
            {editing ? (
              <div className="text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                Editing your verified {t(`review.type.${targetType}`)} review.
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label>{t('pat.deliveredOrder')}</Label>
                  {deliveredOrders.length === 0 ? (
                    <div className="text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                      No delivered orders yet. You can review a pharmacy or delivery partner after your order is delivered.
                    </div>
                  ) : (
                    <Select value={orderId} onValueChange={setOrderId}>
                      <SelectTrigger><SelectValue placeholder="Select delivered order" /></SelectTrigger>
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
                <div className="space-y-1.5">
                  <Label>{t('review.targetType')}</Label>
                  <Select value={targetType} onValueChange={(v) => setTargetType(v as TargetType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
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
                  <p className="text-[13px] text-muted-foreground">
                    Doctor reviews are written from a completed appointment; lab reviews from a completed lab order.
                  </p>
                </div>
              </>
            )}

            {/* Rating */}
            <div className="space-y-1.5">
              <Label>{t('review.rating')}</Label>
              <StarPicker value={rating} onChange={setRating} />
            </div>

            {/* Title */}
            <div className="space-y-1.5">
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
            <div className="space-y-1.5">
              <Label htmlFor="review-comment">{t('review.comment')}</Label>
              <Textarea
                id="review-comment"
                placeholder={t('review.comment')}
                rows={4}
                maxLength={2000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => { setDialogOpen(false); resetForm() }}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submit} disabled={submitting || (!editing && !orderId)}>
              {submitting ? t('common.loading') : t('review.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('review.delete')}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete your review. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/10">
              {t('review.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Footer notice */}
      <div className="text-[13px] text-muted-foreground">
        {session ? `Logged in as ${session.name}. ` : ''}Reviews help your community discover trusted care.
      </div>
    </div>
  )
}

// Re-export StarDisplay so other views can use it
export { StarDisplay, StarPicker }
