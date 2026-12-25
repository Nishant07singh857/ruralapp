'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { useCreateReview, useDoctors, useReviews } from '@/lib/query/hooks'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Star, ShieldCheck, Languages, Award, BookOpen, PlusCircle, Search } from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { StarDisplay, StarPicker } from './reviews'
import { toast } from 'sonner'
import { EmptyArt, AvatarDisc, fmtDate, fmtRating, safeNumber, SortSelect, ShowMore, tOr, useVisibleCount, useInFlightGuard } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface Doctor {
  id: string
  specialty: string
  qualification: string | null
  registrationNumber: string | null
  experienceYears: number
  consultationFee: number
  languages: string | null
  rating: number
  ratingCount?: number | null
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
  const guard = useInFlightGuard()
  const reviewsQuery = useReviews<{ items: DoctorReview[]; avgRating: number | null; ratingCount: number }>('DOCTOR', doctor.id, open)
  const createReview = useCreateReview()
  const reviews = reviewsQuery.data?.items || []
  const avg = reviewsQuery.data?.avgRating ?? null
  const count = reviewsQuery.data?.ratingCount || 0
  const loading = reviewsQuery.isLoading
  const error = reviewsQuery.error ? friendlyError(reviewsQuery.error) : null
  const [writeOpen, setWriteOpen] = React.useState(false)
  const [rating, setRating] = React.useState(5)
  const [title, setTitle] = React.useState('')
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  // Verified reviews: only a completed appointment with this doctor
  // can be reviewed. Loaded when the write form opens.
  const [completedAppointmentId, setCompletedAppointmentId] = React.useState<string | null>(null)
  const [appointmentChecked, setAppointmentChecked] = React.useState(false)
  React.useEffect(() => {
    if (!writeOpen) return
    let cancelled = false
    api
      .get<{ items: Array<{ id: string; doctorId: string; status: string }> }>('/appointments')
      .then((data) => {
        if (cancelled) return
        const match = (data.items || []).find((a) => a.doctorId === doctor.id && a.status === 'COMPLETED')
        setCompletedAppointmentId(match?.id || null)
        setAppointmentChecked(true)
      })
      .catch(() => {
        if (!cancelled) setAppointmentChecked(true)
      })
    return () => { cancelled = true }
  }, [writeOpen, doctor.id])

  const { refetch: refetchReviews } = reviewsQuery
  const load = React.useCallback(async () => { await refetchReviews() }, [refetchReviews])


  const submit = async () => {
    if (!completedAppointmentId) {
      toast.error(t('review.doctorAfterAppointment'))
      return
    }
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      await createReview.mutateAsync({
        targetType: 'DOCTOR',
        targetId: doctor.id,
        rating,
        title: title || undefined,
        comment: comment || undefined,
        appointmentId: completedAppointmentId,
      })
      toast.success(t('review.created'))
      setWriteOpen(false)
      setTitle('')
      setComment('')
      setRating(5)
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-card sm:max-w-lg">
          <LocalizedDialogClose />
        <DialogHeader className="text-start">
          <Eyebrow>{t('review.reviewsTab')}</Eyebrow>
          <DialogTitle className="text-2xl font-medium tracking-tight text-sw-forest pe-12">
            {doctor.user.name}
          </DialogTitle>
          <DialogDescription className="text-base text-sw-muted">{doctor.specialty}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <DesignLoadingState label={t('common.loading')} rows={2} />
        ) : error ? (
          <DesignErrorState
            title={t('common.error')}
            description={error}
            action={
              <ArrowButton size="sm" onClick={load}>
                {t('common.retry')}
              </ArrowButton>
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-sw-mint p-4">
              <div className="flex items-center gap-3">
                <span className="text-3xl font-semibold tabular-nums text-sw-forest">
                  {fmtRating(avg)}
                </span>
                <span>
                  <StarDisplay value={avg || 0} size={18} />
                  <span className="mt-0.5 block text-sm text-sw-muted">
                    {t('pat2.doctors.reviewCount', { count })}
                  </span>
                </span>
              </div>
              <Button size="sm" variant="outline" onClick={() => setWriteOpen(true)}>
                <PlusCircle className="size-5" aria-hidden />
                {t('review.write')}
              </Button>
            </div>

            {reviews.length === 0 ? (
              <EmptyArt kind="heart"
               
                title={t('review.noReviews')}
                sub={t('pat2.doctors.firstReview', { name: doctor.user.name })}
              />
            ) : (
              <ul className="divide-y divide-sw-hairline">
                {reviews.map((r) => (
                  <li key={r.id} className="space-y-1.5 py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StarDisplay value={r.rating} />
                      {r.title && (
                        <span className="text-base font-semibold text-sw-forest">{r.title}</span>
                      )}
                    </div>
                    {r.comment && (
                      <p className="text-base leading-relaxed whitespace-pre-wrap text-sw-muted">
                        {r.comment}
                      </p>
                    )}
                    <span className="block text-sm text-sw-muted">
                      {fmtDate(r.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Write review dialog */}
        <Dialog open={writeOpen} onOpenChange={setWriteOpen}>
          <DialogContent showCloseButton={false} className="rounded-card border-sw-hairline bg-sw-card sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <LocalizedDialogClose />
            <DialogHeader className="text-start">
              <DialogTitle className="flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest pe-12">
                <Star className="size-6 fill-sw-olive text-sw-olive" aria-hidden />
                {t('review.write')}
              </DialogTitle>
              <DialogDescription className="text-base text-sw-muted">{doctor.user.name}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              {appointmentChecked && !completedAppointmentId && (
                <p className="rounded-card bg-sw-sage p-4 text-base leading-relaxed text-sw-forest">
                  {t('pat2.doctors.verifiedReviewNote', { name: doctor.user.name })}
                </p>
              )}
              <div className="space-y-2">
                <p className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink text-base text-sw-forest">{t('review.rating')}</p>
                <StarPicker value={rating} onChange={setRating} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="review-title" className="text-base font-semibold text-sw-forest">
                  {t('review.titleField')}
                </Label>
                <Input
                  id="review-title"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('review.titleField')}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="review-comment" className="text-base font-semibold text-sw-forest">
                  {t('review.comment')}
                </Label>
                <Textarea
                  id="review-comment"
                  rows={4}
                  maxLength={2000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t('review.comment')}
                  className="rounded-card border-input bg-sw-card px-5"
                />
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setWriteOpen(false)}>
                {t('common.cancel')}
              </Button>
              <ArrowButton
                onClick={submit}
                disabled={submitting || (appointmentChecked && !completedAppointmentId)}
              >
                {submitting ? t('common.loading') : t('review.submit')}
              </ArrowButton>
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
  const doctorsQuery = useDoctors<{ items: Doctor[] }>()
  const doctors = doctorsQuery.data?.items || []
  const loading = doctorsQuery.isLoading
  const error = doctorsQuery.error ? friendlyError(doctorsQuery.error) : null
  const [reviewsDoctor, setReviewsDoctor] = React.useState<Doctor | null>(null)
  const [query, setQuery] = React.useState('')
  const [specialty, setSpecialty] = React.useState('')
  const [sort, setSort] = React.useState('rating')
  const visible = useVisibleCount(20, `${query}|${specialty}|${sort}`)
  const specialties = Array.from(new Set(doctors.map((d) => d.specialty).filter(Boolean)))
  const specialtyLabel = (sp: string) => {
    const key = `pat.specialty.${sp}`
    const label = t(key)
    return label === key ? sp : label
  }
  const visibleDoctors = doctors
    .filter((d) => d?.user?.name)
    .filter((d) => {
      const q = query.trim().toLowerCase()
      const hay = `${d.user.name} ${d.specialty || ''} ${specialtyLabel(d.specialty || '')}`.toLowerCase()
      const matchesQuery = !q || hay.includes(q)
      return matchesQuery && (!specialty || d.specialty === specialty)
    })
    .sort((a, b) => sort === 'fee'
      ? safeNumber(a.consultationFee, Number.MAX_SAFE_INTEGER) - safeNumber(b.consultationFee, Number.MAX_SAFE_INTEGER)
      : sort === 'name'
        ? String(a.user.name).localeCompare(String(b.user.name))
        : sort === 'experience'
          ? safeNumber(b.experienceYears) - safeNumber(a.experienceYears)
          : safeNumber(b.rating) - safeNumber(a.rating))

  const { refetch } = doctorsQuery
  const load = React.useCallback(() => { refetch() }, [refetch])


  const openBooking = (d: Doctor) => {
    setView('book-appointment', { doctorId: d.id })
  }

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={load}>
            {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }

  return (
    <div className="space-y-6 pb-10">
      <header>
        <Eyebrow>{t('pat2.doctors.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
          {t('nav.doctors')}
        </h1>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">
          {t('pat.doctorsSub')}
        </p>
      </header>

      {/* Pill search + specialty chips (showcase doctor booking) */}
      <div className="p-focal-mint p-rise space-y-3 p-4 sm:p-5">
        <div className="flex items-center gap-2 rounded-full border border-sw-hairline bg-sw-card p-1.5 ps-5 shadow-[0_10px_28px_-18px_rgb(11_61_42/0.35)]">
          <Search className="size-6 shrink-0 text-sw-olive" aria-hidden />
          <Input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('pat3.doctors.search')}
            aria-label={t('pat3.doctors.search')}
            className="min-h-12 min-w-0 flex-1 border-0 bg-transparent px-1 text-base shadow-none focus-visible:ring-0"
          />
        </div>
        {specialties.length > 1 && (
          <div className="sw-phone-rail -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {['', ...specialties].map((sp) => (
              <button
                key={sp || 'all'}
                type="button"
                aria-pressed={specialty === sp}
                onClick={() => setSpecialty(sp)}
                className={
                  specialty === sp
                    ? 'inline-flex min-h-12 shrink-0 items-center rounded-full bg-sw-forest px-5 text-base font-semibold text-sw-cream dark:bg-sw-lime dark:text-sw-forest transition-[background-color,transform] duration-200 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.98]'
                    : 'inline-flex min-h-12 shrink-0 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-semibold text-sw-forest transition-[background-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.98]'
                }
              >
                {sp ? specialtyLabel(sp) : t('pat3.doctors.all')}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base text-sw-muted" role="status">{tOr(t, 'pat2.doctors.count', `${visibleDoctors.length} doctors`, { count: visibleDoctors.length })}</p>
        <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
          options={[
            { value: 'rating', label: t('pat.sortRating') },
            { value: 'fee', label: tOr(t, 'pat2.doctors.sortFee', 'Lowest fee') },
            { value: 'experience', label: tOr(t, 'pat2.doctors.sortExperience', 'Most experienced') },
            { value: 'name', label: t('pat.sortName') },
          ]} />
      </div>
      {visibleDoctors.length === 0 ? (
        doctors.length > 0 ? (
          <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
            action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setQuery(''); setSpecialty('') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
        ) : (
          <EmptyArt kind="heart" title={t('pat.noDoctors')} sub={t('pat.doctorsSoon')} />
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleDoctors.slice(0, visible.count).map((d) => {
            const langs = d.languages ? d.languages.split(',').map((s) => s.trim()).filter(Boolean) : []
            const meta = [
              d.qualification
                ? { icon: Award, text: d.qualification }
                : null,
              d.experienceYears > 0
                ? {
                    icon: BookOpen,
                    text: t('pat2.doctors.experience', { years: d.experienceYears }),
                  }
                : null,
              d.registrationNumber
                ? {
                    icon: ShieldCheck,
                    text: t('pat2.doctors.regNo', { number: d.registrationNumber }),
                  }
                : null,
              langs.length > 0
                ? { icon: Languages, text: langs.join(', ') }
                : null,
            ].filter(Boolean) as Array<{
              icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
              text: string
            }>
            return (
              <article
                key={d.id}
                className="p-card p-rise flex flex-col gap-4 p-5 sm:p-6"
              >
                <div className="flex items-start gap-4">
                  {d.user.avatarUrl ? (
                    <img
                      src={d.user.avatarUrl}
                      alt={d.user.name}
                      width={128} height={128} loading="lazy" decoding="async" className="size-16 shrink-0 rounded-full border border-sw-hairline object-cover"
                    />
                  ) : (
                    <AvatarDisc name={d.user.name} size="size-16" className="text-xl" />
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="text-xl leading-snug font-semibold text-sw-forest">
                      {d.user.name}
                    </h2>
                    <p className="mt-0.5 text-base text-sw-muted">{specialtyLabel(d.specialty)}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {d.verificationStatus === 'APPROVED' && (
                        <Sticker tone="sage">
                          <ShieldCheck aria-hidden />
                          {t('pat.verified')}
                        </Sticker>
                      )}
                      <button
                        type="button"
                        onClick={() => setReviewsDoctor(d)}
                        aria-label={t('pat2.doctors.readReviews', { name: d.user.name })}
                        className="inline-flex min-h-12 items-center gap-1.5 rounded-full bg-sw-sage px-3.5 text-base font-semibold text-sw-forest transition-[color,background-color,border-color,transform] hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none motion-safe:active:scale-[0.99]"
                      >
                        <Star className="size-5 fill-sw-olive text-sw-olive" aria-hidden />
                        {d.rating > 0 && (d.ratingCount ?? 0) > 0 ? (
                          <span className="tabular-nums">{fmtRating(d.rating)} ({d.ratingCount})</span>
                        ) : null}
                        <span className="font-medium text-sw-muted">{t('review.reviewsTab')}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {meta.length > 0 && (
                  <ul className="divide-y divide-sw-hairline border-y border-sw-hairline">
                    {meta.map((row, i) => (
                      <li
                        key={`${i}-${row.text}`}
                        className="flex items-start gap-2.5 py-2.5 text-base text-sw-muted"
                      >
                        <row.icon className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
                        <span>{row.text}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-auto flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm text-sw-muted">{t('pat.consultation')}</p>
                    <p className="text-2xl font-semibold tabular-nums text-sw-forest">
                      <Currency amount={d.consultationFee} />
                    </p>
                  </div>
                  <ArrowButton onClick={() => openBooking(d)}>
                    {t('pat.book')}
                  </ArrowButton>
                </div>
              </article>
            )
          })}
        </div>
      )}
      <ShowMore shown={Math.min(visible.count, visibleDoctors.length)} total={visibleDoctors.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, visibleDoctors.length)} of ${visibleDoctors.length}`, { shown: Math.min(visible.count, visibleDoctors.length), total: visibleDoctors.length })} />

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
