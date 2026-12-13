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
import { Badge } from '@/components/ui/badge'
import { CheckCircle2, Circle, Phone, Star, Truck, Camera, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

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
const STEP_LABELS: Record<string, string> = {
  ASSIGNED: 'Partner assigned',
  ACCEPTED: 'Partner accepted',
  AT_PHARMACY: 'At pharmacy',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'On the way',
  ARRIVED: 'Arrived at your door',
  DELIVERED: 'Delivered',
}

function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} star`}
          aria-checked={value === n}
          role="radio"
          onClick={() => onChange(n)}
          className="p-0.5 min-h-11 min-w-11 inline-flex items-center justify-center"
        >
          <Star className={`h-6 w-6 ${n <= value ? 'fill-[#b7e26b] text-[#b7e26b]' : 'text-muted-foreground/40'}`} />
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
  const [rating, setRating] = React.useState(5)
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [done, setDone] = React.useState(false)

  if (alreadyReviewed || done) {
    return (
      <div className="flex items-center gap-2 text-sm text-success">
        <CheckCircle2 className="h-4 w-4" /> You reviewed {label}. Thank you!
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
          ? 'Review submitted — it will appear after a quick check.'
          : 'Review published. Thank you!',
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
    <div className="space-y-2 rounded-md border p-3">
      <div className="text-sm font-medium flex items-center gap-2">
        Rate {label}
        <Badge variant="outline" className="text-[13px] text-success bg-secondary border-border">
          <ShieldCheck className="h-3 w-3 mr-1" /> Verified order
        </Badge>
      </div>
      <Stars value={rating} onChange={setRating} />
      <Textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="How was it? (optional)"
        maxLength={2000}
        rows={2}
      />
      <Button size="sm" className="min-h-11" onClick={submit} disabled={submitting}>
        {submitting ? 'Submitting…' : 'Submit review'}
      </Button>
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
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Truck className="h-4 w-4 text-primary" /> Delivery tracking
          {delivery.etaMinutes != null && delivery.status !== 'DELIVERED' && (
            <Badge variant="outline" className="text-[13px]">ETA ~{delivery.etaMinutes} min</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {failed ? (
          <p className="text-sm text-destructive">
            This delivery could not be completed ({delivery.status.toLowerCase()}). Please contact support or the pharmacy.
          </p>
        ) : (
          <ol className="space-y-2">
            {STEPS.map((step, i) => {
              const doneStep = stepIndex >= i
              const current = stepIndex === i
              return (
                <li key={step} className="flex items-center gap-2.5 text-sm">
                  {doneStep ? (
                    <CheckCircle2 className={`h-4.5 w-4.5 h-[18px] w-[18px] ${current ? 'text-primary' : 'text-success'}`} />
                  ) : (
                    <Circle className="h-[18px] w-[18px] text-muted-foreground/40" />
                  )}
                  <span className={current ? 'font-semibold' : doneStep ? '' : 'text-muted-foreground'}>
                    {STEP_LABELS[step]}
                  </span>
                  {current && delivery.status !== 'DELIVERED' && (
                    <span className="text-[13px] text-muted-foreground">· live</span>
                  )}
                </li>
              )
            })}
          </ol>
        )}

        {delivery.partnerName && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              Partner: <span className="font-medium">{delivery.partnerName}</span>
            </span>
            {delivery.partnerPhone && delivery.status !== 'DELIVERED' && (
              <a
                href={`tel:${delivery.partnerPhone}`}
                className="inline-flex items-center gap-1 text-primary hover:underline min-h-11"
              >
                <Phone className="h-3.5 w-3.5" /> {delivery.partnerPhone}
              </a>
            )}
          </div>
        )}

        {delivery.otp && delivery.status !== 'DELIVERED' && (
          <div className="rounded-md bg-secondary text-success border border-border px-3 py-2">
            <div className="text-[13px] text-success">
              Share this OTP with the delivery partner only when your order arrives
            </div>
            <div className="font-mono text-2xl font-semibold tracking-widest">{delivery.otp}</div>
          </div>
        )}

        {delivery.hasProofPhoto && (
          <div className="space-y-2">
            <Button variant="outline" size="sm" className="min-h-11" onClick={viewProof}>
              <Camera className="h-4 w-4" /> View proof-of-delivery photo
            </Button>
            {proofUrl && (
              <img src={proofUrl} alt="Proof of delivery" width={640} height={480} loading="lazy" decoding="async" className="max-h-64 w-auto rounded-md border" />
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
                label={delivery.partnerName || 'your delivery partner'}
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
