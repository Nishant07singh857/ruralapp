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

interface PharmacyLite { id: string; name: string }
interface DoctorLite { id: string; user: { name: string } }
interface LabLite { id: string; name: string }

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
              className={`h-6 w-6 transition-colors ${active ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/40 hover:text-amber-400'}`}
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
          className={`${n <= Math.round(value) ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/30'}`}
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
              <Badge variant="outline" className="text-[11px] bg-muted/40 capitalize">
                {t(`review.type.${review.targetType}`)}
              </Badge>
              <StarDisplay value={review.rating} />
              <span className="text-xs text-muted-foreground">{review.rating}.0</span>
              {review.hidden && (
                <Badge variant="outline" className="text-[10px] text-rose-700 bg-rose-50 border-rose-200">
                  {t('review.hidden')}
                </Badge>
              )}
              {review.moderated && (
                <Badge variant="outline" className="text-[10px] text-amber-700 bg-amber-50 border-amber-200">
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
              <Trash2 className="h-4 w-4 text-rose-600" />
            </Button>
          </div>
        </div>
        {review.comment && (
          <p className="text-sm text-muted-foreground line-clamp-4 whitespace-pre-wrap">{review.comment}</p>
        )}
        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/40">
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

  // Lookup lists for the target picker
  const [pharmacies, setPharmacies] = React.useState<PharmacyLite[]>([])
  const [doctors, setDoctors] = React.useState<DoctorLite[]>([])
  const [labs, setLabs] = React.useState<LabLite[]>([])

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
      const [p, d, l] = await Promise.all([
        api.get<{ items: PharmacyLite[] }>('/pharmacies?verifiedOnly=true').catch(() => ({ items: [] })),
        api.get<{ items: DoctorLite[] }>('/doctors').catch(() => ({ items: [] })),
        api.get<{ items: LabLite[] }>('/labs?verifiedOnly=true').catch(() => ({ items: [] })),
      ])
      setPharmacies((p as any).items || [])
      setDoctors((d as any).items || [])
      setLabs((l as any).items || [])
    } catch {
      // silent — picker lists will just be empty
    }
  }, [])

  React.useEffect(() => { load(); loadGrantees() }, [load, loadGrantees])

  const resetForm = () => {
    setTargetType('PHARMACY')
    setTargetId('')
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
    setRating(r.rating)
    setTitle(r.title || '')
    setComment(r.comment || '')
    setDialogOpen(true)
  }

  const submit = async () => {
    if (!targetId) {
      toast.error('Please pick a ' + t(`review.type.${targetType}`))
      return
    }
    setSubmitting(true)
    try {
      if (editing) {
        // Delete + create new (since no PATCH-for-own endpoint)
        await api.del(`/reviews/${editing.id}`)
        await api.post('/reviews', {
          targetType, targetId, rating, title: title || undefined, comment: comment || undefined,
        })
        toast.success(t('review.updated'))
      } else {
        await api.post('/reviews', {
          targetType, targetId, rating, title: title || undefined, comment: comment || undefined,
        })
        toast.success(t('review.created'))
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

  // Grantee options for current targetType
  const granteeOptions = React.useMemo(() => {
    if (targetType === 'PHARMACY') return pharmacies.map((p) => ({ id: p.id, name: p.name }))
    if (targetType === 'DOCTOR') return doctors.map((d) => ({ id: d.id, name: d.user?.name || 'Doctor' }))
    if (targetType === 'LAB') return labs.map((l) => ({ id: l.id, name: l.name }))
    return []
  }, [targetType, pharmacies, doctors, labs])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <StarIcon className="h-5 w-5 text-amber-500" />
            {t('review.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('review.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Refresh</span>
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
              <StarIcon className="h-5 w-5 text-amber-500" />
              {editing ? t('review.edit') : t('review.write')}
            </DialogTitle>
            <DialogDescription>{t('review.subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {/* Target type */}
            <div className="space-y-1.5">
              <Label>{t('review.targetType')}</Label>
              <Select value={targetType} onValueChange={(v) => { setTargetType(v as TargetType); setTargetId('') }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TARGET_TYPES.map((tt) => (
                    <SelectItem key={tt} value={tt}>{t(`review.type.${tt}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Target id */}
            <div className="space-y-1.5">
              <Label>{t(`review.type.${targetType}`)}</Label>
              {targetType === 'DELIVERY' ? (
                <Input
                  placeholder="Delivery ID / name"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                />
              ) : granteeOptions.length === 0 ? (
                <div className="text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                  No {t(`review.type.${targetType}`).toLowerCase()}s available. Try again later.
                </div>
              ) : (
                <Select value={targetId} onValueChange={setTargetId}>
                  <SelectTrigger><SelectValue placeholder={t('review.targetId')} /></SelectTrigger>
                  <SelectContent>
                    {granteeOptions.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Rating */}
            <div className="space-y-1.5">
              <Label>{t('review.rating')}</Label>
              <StarPicker value={rating} onChange={setRating} />
            </div>

            {/* Title */}
            <div className="space-y-1.5">
              <Label>{t('review.titleField')}</Label>
              <Input
                placeholder={t('review.titleField')}
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            {/* Comment */}
            <div className="space-y-1.5">
              <Label>{t('review.comment')}</Label>
              <Textarea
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
            <Button onClick={submit} disabled={submitting || !targetId}>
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
            <AlertDialogAction onClick={confirmDelete} className="bg-rose-600 hover:bg-rose-700">
              {t('review.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Footer notice */}
      <div className="text-[11px] text-muted-foreground">
        {session ? `Logged in as ${session.name}. ` : ''}Reviews help your community discover trusted care.
      </div>
    </div>
  )
}

// Re-export StarDisplay so other views can use it
export { StarDisplay, StarPicker }
