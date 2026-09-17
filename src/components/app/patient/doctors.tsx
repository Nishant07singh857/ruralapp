'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { Stethoscope, Star, Calendar, ShieldCheck, Languages, Award, BookOpen, PlusCircle, MessageSquare } from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { StarDisplay, StarPicker } from './reviews'
import { toast } from 'sonner'

interface Doctor {
  id: string
  specialty: string
  qualification: string | null
  registrationNumber: string | null
  experienceYears: number
  consultationFee: number
  languages: string | null
  rating: number
  verificationStatus: string
  user: { name: string; avatarUrl: string | null }
}

interface DoctorReview {
  id: string
  rating: number
  title: string | null
  comment: string | null
  createdAt: string
}

// ---------------- Doctor reviews dialog ----------------
function DoctorReviewsDialog({ doctor, open, onOpenChange }: {
  doctor: Doctor
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const t = useT()
  const [reviews, setReviews] = React.useState<DoctorReview[]>([])
  const [avg, setAvg] = React.useState<number | null>(null)
  const [count, setCount] = React.useState(0)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [writeOpen, setWriteOpen] = React.useState(false)
  const [rating, setRating] = React.useState(5)
  const [title, setTitle] = React.useState('')
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!open) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: DoctorReview[]; avgRating: number | null; ratingCount: number }>(
        `/reviews?targetType=DOCTOR&targetId=${encodeURIComponent(doctor.id)}`
      )
      setReviews(data.items || [])
      setAvg(data.avgRating ?? null)
      setCount(data.ratingCount || 0)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [doctor.id, open])

  React.useEffect(() => { load() }, [load])

  const submit = async () => {
    setSubmitting(true)
    try {
      await api.post('/reviews', {
        targetType: 'DOCTOR',
        targetId: doctor.id,
        rating,
        title: title || undefined,
        comment: comment || undefined,
      })
      toast.success(t('review.created'))
      setWriteOpen(false)
      setTitle('')
      setComment('')
      setRating(5)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Stethoscope className="h-5 w-5 text-primary" />
            {doctor.user.name}
          </DialogTitle>
          <DialogDescription>{doctor.specialty} • {t('review.reviewsTab')}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2 py-4 text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap rounded-md bg-muted/30 px-3 py-2">
              <div className="flex items-center gap-3">
                <StarDisplay value={avg || 0} size={18} />
                <div className="text-sm">
                  <span className="font-semibold">{avg ? avg.toFixed(1) : '—'}</span>
                  <span className="text-muted-foreground"> ({count} review{count !== 1 ? 's' : ''})</span>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => setWriteOpen(true)}>
                <PlusCircle className="h-4 w-4" />
                {t('review.write')}
              </Button>
            </div>

            {reviews.length === 0 ? (
              <EmptyState icon={Star} title={t('review.noReviews')} message={`Be the first to review ${doctor.user.name}.`} />
            ) : (
              <div className="space-y-2">
                {reviews.map((r) => (
                  <div key={r.id} className="rounded-lg border border-border/60 p-3 space-y-1">
                    <div className="flex items-center gap-2">
                      <StarDisplay value={r.rating} />
                      {r.title && <span className="font-medium text-sm">{r.title}</span>}
                    </div>
                    {r.comment && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{r.comment}</p>}
                    <span className="text-[11px] text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Write review dialog */}
        <Dialog open={writeOpen} onOpenChange={setWriteOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Star className="h-5 w-5 text-amber-500" />
                {t('review.write')}
              </DialogTitle>
              <DialogDescription>{doctor.user.name}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>{t('review.rating')}</Label>
                <StarPicker value={rating} onChange={setRating} />
              </div>
              <div className="space-y-1.5">
                <Label>{t('review.titleField')}</Label>
                <Input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('review.titleField')} />
              </div>
              <div className="space-y-1.5">
                <Label>{t('review.comment')}</Label>
                <Textarea rows={4} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('review.comment')} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setWriteOpen(false)}>{t('common.cancel')}</Button>
              <Button onClick={submit} disabled={submitting}>
                {submitting ? t('common.loading') : t('review.submit')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  )
}

export function DoctorsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [doctors, setDoctors] = React.useState<Doctor[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reviewsDoctor, setReviewsDoctor] = React.useState<Doctor | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Doctor[] }>('/doctors')
      setDoctors(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openBooking = (d: Doctor) => {
    setView('book-appointment', { doctorId: d.id })
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <Stethoscope className="h-5 w-5 text-primary" />
          {t('nav.doctors')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Verified doctors for digital consultations and e-prescriptions.
        </p>
      </div>

      {doctors.length === 0 ? (
        <EmptyState
          icon={Stethoscope}
          title="No doctors available"
          message="Verified doctors will appear here soon. Please check back later."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctors.map((d) => {
            const langs = d.languages ? d.languages.split(',').map((s) => s.trim()).filter(Boolean) : []
            return (
              <Card key={d.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 text-base font-semibold">
                      {d.user.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{d.user.name}</div>
                      <div className="text-xs text-muted-foreground">{d.specialty}</div>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {d.verificationStatus === 'APPROVED' && (
                          <Badge variant="outline" className="text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200 px-1 py-0">
                            <ShieldCheck className="h-2.5 w-2.5 mr-0.5" />
                            Verified
                          </Badge>
                        )}
                        <button
                          onClick={() => setReviewsDoctor(d)}
                          className="inline-flex items-center gap-0.5 text-[11px] text-amber-600 hover:underline"
                          aria-label={`Read reviews for ${d.user.name}`}
                        >
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                          <span className="font-medium">{d.rating.toFixed(1)}</span>
                          <MessageSquare className="h-3 w-3 ml-1" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {d.qualification && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <Award className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{d.qualification}</span>
                      </div>
                    )}
                    {d.experienceYears > 0 && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <BookOpen className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{d.experienceYears} year{d.experienceYears > 1 ? 's' : ''} experience</span>
                      </div>
                    )}
                    {d.registrationNumber && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>Reg. {d.registrationNumber}</span>
                      </div>
                    )}
                    {langs.length > 0 && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <Languages className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{langs.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border/40">
                    <div>
                      <div className="text-xs text-muted-foreground">Consultation</div>
                      <div className="font-semibold"><Currency amount={d.consultationFee} /></div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => setReviewsDoctor(d)} aria-label={t('review.reviewsTab')}>
                        <Star className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t('review.reviewsTab')}</span>
                      </Button>
                      <Button size="sm" onClick={() => openBooking(d)}>
                        <Calendar className="h-3.5 w-3.5" />
                        Book
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {reviewsDoctor && (
        <DoctorReviewsDialog
          doctor={reviewsDoctor}
          open={!!reviewsDoctor}
          onOpenChange={(o) => !o && setReviewsDoctor(null)}
        />
      )}
    </div>
  )
}
