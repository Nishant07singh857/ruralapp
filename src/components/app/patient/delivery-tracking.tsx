'use client'

// Patient delivery tracking + verified review (90-day, partition C).
// Live states from the delivery state machine, partner + ETA, proof
// photo (signed URL), and — once DELIVERED — verified review forms
// for the pharmacy and the delivery partner tied to this order.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  CheckCircle2, Phone, Star, Truck, Camera, ShieldCheck, UserCheck, Store,
  PackageCheck, Navigation, MapPin, TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'

export interface TrackingDelivery {
  id: string
  status: string
  partnerId?: string | null
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  otp: string | null
  hasProofPhoto?: boolean
}

const STEPS = ['ASSIGNED', 'ACCEPTED', 'AT_PHARMACY', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED', 'DELIVERED'] as const
const STEP_LABEL_KEYS: Record<string, string> = {
  ASSIGNED: 'pat2.track.stepAssigned',
  ACCEPTED: 'pat2.track.stepAccepted',
  AT_PHARMACY: 'pat2.track.stepAtPharmacy',
  PICKED_UP: 'pat2.track.stepPickedUp',
  IN_TRANSIT: 'pat2.track.stepInTransit',
  ARRIVED: 'pat2.track.stepArrived',
  DELIVERED: 'pat2.track.stepDelivered',
}

const STEP_ICONS: Record<string, typeof Truck> = {
  ASSIGNED: UserCheck,
  ACCEPTED: CheckCircle2,
  AT_PHARMACY: Store,
  PICKED_UP: PackageCheck,
  IN_TRANSIT: Truck,
  ARRIVED: MapPin,
  DELIVERED: CheckCircle2,
}

function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const t = useT()
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label={t('pat2.track.rating')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={t('pat2.track.star', { n })}
          aria-checked={value === n}
          role="radio"
          onClick={() => onChange(n)}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full p-0.5 transition-transform focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-90"
        >
          <Star className={`h-8 w-8 ${n <= value ? 'fill-sw-olive text-sw-olive' : 'text-sw-muted/40'}`} aria-hidden />
        </button>
      ))}
    </div>
  )
}

function ReviewForm({
  orderId,
  targetType,
  targetId,
  label,
  alreadyReviewed,
  onDone,
}: {
  orderId: string
  targetType: 'PHARMACY' | 'DELIVERY'
  targetId: string
  label: string
  alreadyReviewed: boolean
  onDone: () => void
}) {
  const t = useT()
  const [rating, setRating] = React.useState(5)
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [done, setDone] = React.useState(false)

  if (alreadyReviewed || done) {
    return (
      <div className="flex items-center gap-3 rounded-[20px] bg-sw-mint p-5 text-base font-medium text-sw-forest">
        <CheckCircle2 className="h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
        {t('pat2.track.reviewed', { label })}
      </div>
    )
  }
  const submit = async () => {
    setSubmitting(true)
    try {
      const res = await api.post<{ moderationStatus: string }>('/reviews', {
        targetType,
        targetId,
        rating,
        comment: comment.trim() || undefined,
        orderId,
      })
      toast.success(
        res.moderationStatus === 'PENDING_REVIEW'
          ? t('pat2.track.reviewPending')
          : t('pat2.track.reviewPublished'),
      )
      setDone(true)
      onDone()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }
  return (
    <div className="space-y-3 rounded-[20px] bg-sw-sage p-5">
      <div className="flex flex-wrap items-center gap-2 text-base font-semibold text-sw-ink">
        {t('pat2.track.rate', { label })}
        <Sticker tone="lime">
          <ShieldCheck aria-hidden /> {t('pat2.track.verifiedOrder')}
        </Sticker>
      </div>
      <Stars value={rating} onChange={setRating} />
      <Textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder={t('pat2.track.commentPlaceholder')}
        className="rounded-[20px] bg-sw-card text-base"
        maxLength={2000}
        rows={2}
      />
      <ArrowButton size="sm" onClick={submit} disabled={submitting}>
        {submitting ? t('pat2.track.submitting') : t('pat2.track.submitReview')}
      </ArrowButton>
    </div>
  )
}

export function DeliveryTracking({
  orderId,
  orderStatus,
  pharmacyId,
  pharmacyName,
  delivery,
}: {
  orderId: string
  orderStatus: string
  pharmacyId: string
  pharmacyName: string
  delivery: TrackingDelivery
}) {
  const t = useT()
  const stepIndex = STEPS.indexOf(delivery.status as (typeof STEPS)[number])
  const failed = delivery.status === 'FAILED' || delivery.status === 'CANCELLED'
  const [reviewedTargets, setReviewedTargets] = React.useState<string[]>([])
  const [proofUrl, setProofUrl] = React.useState<string | null>(null)

  const loadReviewed = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: Array<{ targetType: string }> }>(
        `/reviews?mine=1&orderId=${encodeURIComponent(orderId)}`,
      )
      setReviewedTargets((data.items || []).map((r) => r.targetType))
    } catch {
      // Review state is best-effort; the API still blocks duplicates.
    }
  }, [orderId])

  React.useEffect(() => {
    if (orderStatus === 'DELIVERED') loadReviewed()
  }, [orderStatus, loadReviewed])

  const viewProof = async () => {
    try {
      const data = await api.get<{ signedUrl: string }>(`/delivery/orders/${orderId}/proof-photo`)
      setProofUrl(data.signedUrl)
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  return (
    <Card variant="mint" className="rounded-[1.5rem]">
      <CardHeader className="pb-2">
        <Eyebrow tone="muted">{t('pat2.track.eyebrow')}</Eyebrow>
        <CardTitle className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-medium tracking-tight text-sw-forest">
          <Truck className="h-7 w-7 text-sw-forest" aria-hidden />
          {t('pat2.track.title')}
          {delivery.etaMinutes != null && delivery.status !== 'DELIVERED' && (
            <Sticker tone="lime">{t('pat2.track.eta', { mins: delivery.etaMinutes })}</Sticker>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {failed ? (
          <div className="flex items-start gap-3 rounded-[20px] border border-destructive/40 bg-sw-card p-5 text-base leading-relaxed text-sw-ink" role="alert">
            <TriangleAlert className="mt-0.5 h-6 w-6 shrink-0 text-destructive" aria-hidden />
            <span>{t('pat2.track.failed', { status: delivery.status.toLowerCase() })}</span>
          </div>
        ) : (
          <ol className="space-y-1">
            {STEPS.map((step, i) => {
              const doneStep = stepIndex >= i
              const current = stepIndex === i
              const StepIcon = STEP_ICONS[step] || Truck
              const isLast = i === STEPS.length - 1
              return (
                <li key={step} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      aria-hidden
                      className={`flex size-12 shrink-0 items-center justify-center rounded-full ${
                        current
                          ? 'bg-sw-lime text-sw-forest motion-safe:animate-pulse'
                          : doneStep
                            ? 'bg-sw-forest text-sw-cream'
                            : 'bg-sw-card text-sw-muted'
                      }`}
                    >
                      <StepIcon className="h-6 w-6" />
                    </span>
                    {!isLast && (
                      <span aria-hidden className={`min-h-5 w-0.5 flex-1 ${doneStep && !current ? 'bg-sw-olive' : 'bg-sw-hairline'}`} />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pb-4 pt-2.5">
                    <span className={`text-base ${current ? 'font-bold text-sw-forest' : doneStep ? 'font-medium text-sw-ink' : 'text-sw-muted'}`}>
                      {t(STEP_LABEL_KEYS[step])}
                    </span>
                    {current && delivery.status !== 'DELIVERED' && (
                      <span className="rounded-full bg-sw-card px-3 py-1 text-sm font-semibold text-sw-olive">
                        {t('pat2.track.live')}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}

        {delivery.partnerName && (
          <div className="flex flex-wrap items-center gap-4 rounded-[20px] bg-sw-card p-5">
            <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
              <Navigation className="h-7 w-7" />
            </span>
            <span className="min-w-0 flex-1 text-base text-sw-muted">
              {t('pat2.track.partner')}
              <span className="block truncate text-lg font-semibold text-sw-ink">{delivery.partnerName}</span>
            </span>
            {delivery.partnerPhone && delivery.status !== 'DELIVERED' && (
              <a
                href={`tel:${delivery.partnerPhone}`}
                className="inline-flex min-h-14 items-center gap-2 rounded-full bg-sw-forest px-6 text-base font-semibold text-sw-cream transition-[color,background-color,transform] hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.98]"
              >
                <Phone className="h-5 w-5" aria-hidden /> {delivery.partnerPhone}
              </a>
            )}
          </div>
        )}

        {delivery.otp && delivery.status !== 'DELIVERED' && (
          <div className="flex items-center gap-4 rounded-[20px] bg-sw-forest p-5 text-sw-cream">
            <ShieldCheck className="h-8 w-8 shrink-0 text-sw-lime" aria-hidden />
            <div>
              <div className="text-base text-sw-cream/85">{t('pat2.track.otpHint')}</div>
              <div className="font-mono text-3xl font-semibold tracking-[0.3em] text-sw-lime">{delivery.otp}</div>
            </div>
          </div>
        )}

        {delivery.hasProofPhoto && (
          <div className="space-y-2">
            <Button variant="outline" size="sm" onClick={viewProof}>
              <Camera className="h-5 w-5" aria-hidden /> {t('pat2.track.viewProof')}
            </Button>
            {proofUrl && (
              <img src={proofUrl} alt={t('pat2.track.proofAlt')} width={640} height={480} loading="lazy" decoding="async" className="h-auto max-h-80 w-auto max-w-full rounded-[20px] border border-sw-hairline object-cover" />
            )}
          </div>
        )}

        {orderStatus === 'DELIVERED' && (
          <div className="space-y-3 pt-1">
            <ReviewForm
              orderId={orderId}
              targetType="PHARMACY"
              targetId={pharmacyId}
              label={pharmacyName}
              alreadyReviewed={reviewedTargets.includes('PHARMACY')}
              onDone={loadReviewed}
            />
            {delivery.partnerId && (
              <ReviewForm
                orderId={orderId}
                targetType="DELIVERY"
                targetId={delivery.partnerId}
                label={delivery.partnerName || t('pat2.track.partnerFallback')}
                alreadyReviewed={reviewedTargets.includes('DELIVERY')}
                onDone={loadReviewed}
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
