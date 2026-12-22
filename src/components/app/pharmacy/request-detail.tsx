'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toPaise } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  ArrowLeft, Megaphone, Clock, User, FileText, RefreshCw,
  Loader2, Coins, Bike, Store, Check, AlertCircle,
} from 'lucide-react'
import {
  ErrorState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { formatINR } from '@/lib/money'
import {
  AgePill, EmptyArt, Segmented, SkeletonRows, durationLabel, fmtDateTime, urgencyTone,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'

interface PharmacyResponse {
  id: string
  requestId: string
  pharmacyId: string
  pharmacy: { name: string; address: string; city: string | null }
  status: string
  quantity: number | null
  price: number | null
  pickupTime: string | null
  deliveryTime: string | null
  notes: string | null
  expiresAt: string | null
  createdAt: string
}

interface MedicineRequest {
  id: string
  medicineName: string
  medicineId: string | null
  quantity: number
  status: string
  radiusKm: number
  notes: string | null
  prescriptionId: string | null
  createdAt: string
  expiresAt: string | null
  patient?: { user?: { name: string } } | null
  responses?: PharmacyResponse[]
}

export function PhRequestDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [request, setRequest] = React.useState<MedicineRequest | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)

  // form
  const [status, setStatus] = React.useState<'AVAILABLE' | 'PARTIALLY_AVAILABLE' | 'CAN_SOURCE' | 'NOT_AVAILABLE'>('AVAILABLE')
  const [quantity, setQuantity] = React.useState<string>('')
  const [price, setPrice] = React.useState<string>('')
  const [pickupTime, setPickupTime] = React.useState<string>('')
  const [deliveryTime, setDeliveryTime] = React.useState<string>('')
  const [notes, setNotes] = React.useState<string>('')

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ request: MedicineRequest }>(`/medicine-requests/${id}`)
      setRequest(data.request)
      // pre-fill quantity with requested quantity
      if (data.request) setQuantity(String(data.request.quantity || 1))
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  React.useEffect(() => { load() }, [load])

  // Live updates
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:request-response', handler)
    return () => window.removeEventListener('swasth:request-response', handler)
  }, [load])

  const myResponse = (request?.responses || []).find((r) => r.pharmacyId === pharmacyId)

  const startEdit = () => {
    if (!myResponse) return
    setStatus(myResponse.status as typeof status)
    setQuantity(myResponse.quantity != null ? String(myResponse.quantity) : '')
    setPrice(myResponse.price != null ? String(myResponse.price / 100) : '')
    setPickupTime(myResponse.pickupTime || '')
    setDeliveryTime(myResponse.deliveryTime || '')
    setNotes(myResponse.notes || '')
    setFormError(null)
    setEditing(true)
  }

  const handleSubmit = async () => {
    if (!id || !pharmacyId) return
    // Inline validation (#40): available quote needs qty + price + a time.
    const qtyNum = Number(quantity)
    const priceNum = Number(price)
    let err: string | null = null
    if (!status) err = t('pro3.pharm.selectStatus')
    else if (status !== 'NOT_AVAILABLE') {
      if (!Number.isInteger(qtyNum) || qtyNum < 1) err = t('fix3.qtyRequired')
      else if (!Number.isFinite(priceNum) || priceNum <= 0) err = t('fix3.priceRequired')
      else if (!pickupTime && !deliveryTime) err = t('fix3.pickupRequired')
    }
    if (err) { setFormError(err); return }
    setFormError(null)
    setSubmitting(true)
    try {
      const body = {
        status,
        quantity: status === 'NOT_AVAILABLE' ? undefined : qtyNum,
        price: status === 'NOT_AVAILABLE' ? undefined : Number(toPaise(priceNum)),
        pickupTime: pickupTime || undefined,
        deliveryTime: deliveryTime || undefined,
        notes: notes || undefined,
      }
      if (editing && myResponse) {
        await api.patch(`/medicine-requests/${id}/responses`, body)
        toast.success(t('fix3.responseUpdated'))
        setEditing(false)
        await load()
      } else {
        await api.post(`/medicine-requests/${id}/responses`, body)
        toast.success(t('pro3.pharm.responseSent'))
        setView('ph-requests')
      }
    } catch (e: any) {
      setFormError(friendlyError(e))
    } finally {
      setSubmitting(false)
    }
  }

  if (!id) return <EmptyArt kind="requests" title={t('pro3.pharm.noRequestSelected')} action={<ArrowButton onClick={() => setView('ph-requests')}>{t('common.back')}</ArrowButton>} />
  if (loading) return <SkeletonRows label={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!request) return <EmptyArt kind="requests" title={t('pro3.pharm.requestNotFound')} action={<ArrowButton onClick={() => setView('ph-requests')}>{t('common.back')}</ArrowButton>} />

  return (
    <div className="space-y-4 pb-28 text-sw-ink min-[600px]:pb-6">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          onClick={() => setView('ph-requests')}
          className="inline-flex min-h-12 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
        </button>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          {t('common.refresh')}
        </Button>
      </div>

      {/* Request summary */}
      <Card className={`rounded-card bg-sw-mint shadow-none ${!myResponse && urgencyTone(request.createdAt, true) === 'danger' ? 'border-destructive/60 shadow-[inset_0_0_0_1px_var(--destructive)]' : 'border-transparent'}`}>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <Eyebrow className="text-sm font-extrabold">{t('pro3.pharm.requestEyebrow')}</Eyebrow>
              <CardTitle className="mt-1 flex items-start gap-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Megaphone className="mt-1 h-7 w-7 shrink-0 text-sw-olive" aria-hidden />
                <span className="min-w-0 break-words">{request.medicineName}</span>
              </CardTitle>
              <CardDescription className="mt-2 text-lg">
                {t('pro3.pharm.requestedQty', { n: request.quantity })} • {t('pro3.pharm.radiusKm', { n: request.radiusKm })}
              </CardDescription>
            </div>
            <StatusBadge status={request.status} label={t(`req.status.${request.status}`) || request.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-sw-muted">
            <span className="inline-flex items-center gap-1">
              <User className="h-4 w-4 shrink-0" aria-hidden /> {request.patient?.user?.name || t('pro3.pharm.patient')}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-4 w-4" aria-hidden /> {t('pro3.pharm.createdAt', { date: fmtDateTime(request.createdAt) })}
            </span>
            <AgePill t={t} iso={request.createdAt} open={!myResponse} />
            {request.expiresAt && new Date(request.expiresAt).getTime() > Date.now() && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sw-lime px-3 py-1 text-sm font-extrabold tabular-nums text-sw-forest">
                <Clock className="h-4 w-4" aria-hidden />
                {t('pharmv6.requests.expiresIn', { age: durationLabel(t, (new Date(request.expiresAt).getTime() - Date.now()) / 60000) })}
              </span>
            )}
            {request.prescriptionId && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sw-card px-2.5 py-0.5 font-extrabold text-sw-forest">
                <FileText className="h-4 w-4" aria-hidden /> {t('pro3.pharm.rxAttached')}
              </span>
            )}
          </div>
          {request.notes && (
            <div className="rounded-card bg-sw-sage px-4 py-3 text-base">{request.notes}</div>
          )}
        </CardContent>
      </Card>

      {/* Respond form or already-responded */}
      {myResponse && !editing ? (
        <Card className="rounded-card border-sw-lime bg-sw-mint shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-xl font-bold tracking-[-0.02em] text-sw-forest">
              <Check className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
              {t('phdash.responded')}
            </CardTitle>
            <CardDescription>{t('pro3.pharm.alreadyResponded')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <StatusBadge status={myResponse.status} label={
                  myResponse.status === 'AVAILABLE' ? t('phdash.available') :
                  myResponse.status === 'PARTIALLY_AVAILABLE' ? t('phdash.partial') :
                  myResponse.status === 'CAN_SOURCE' ? t('phdash.canSource') :
                  t('phdash.notAvailable')
                } />
              </div>
              <Freshness updatedAt={myResponse.createdAt} />
            </div>
            <div className="grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
              <div className="rounded-card bg-sw-card px-4 py-3">
                <div className="text-sm font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.quantity')}</div>
                <div className="text-xl font-extrabold tabular-nums text-sw-forest">{myResponse.quantity ?? '—'}</div>
              </div>
              <div className="rounded-card bg-sw-card px-4 py-3">
                <div className="text-sm font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.price')}</div>
                <div className="text-xl font-extrabold tabular-nums text-sw-forest"><Currency amount={myResponse.price} /></div>
              </div>
              <div className="rounded-card bg-sw-card px-4 py-3">
                <div className="text-sm font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.pickup')}</div>
                <div className="font-bold">{myResponse.pickupTime || '—'}</div>
              </div>
              <div className="rounded-card bg-sw-card px-4 py-3">
                <div className="text-sm font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.delivery')}</div>
                <div className="font-bold">{myResponse.deliveryTime || '—'}</div>
              </div>
            </div>
            {myResponse.notes && (
              <div className="rounded-card bg-sw-card px-4 py-3 text-base text-sw-muted">
                <span className="font-semibold">{t('pro3.pharm.notesLabel')} </span>{myResponse.notes}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setView('ph-requests')}>
                {t('common.back')}
              </Button>
              <Button size="sm" onClick={startEdit}>{t('fix3.editResponse')}</Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="rounded-card border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <Store className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.pharm.respondTitle')}
            </CardTitle>
            <CardDescription>
              {t('pro3.pharm.respondHint')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-base font-bold text-sw-forest">{t('pro3.pharm.status')} <span className="text-destructive">*</span></Label>
                <Segmented
                  value={status}
                  onChange={(v) => setStatus(v as typeof status)}
                  options={[
                    { value: 'AVAILABLE', label: t('phdash.available') },
                    { value: 'PARTIALLY_AVAILABLE', label: t('phdash.partial') },
                    { value: 'CAN_SOURCE', label: t('phdash.canSource') },
                    { value: 'NOT_AVAILABLE', label: t('phdash.notAvailable') },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="resp-qty" className="text-base font-bold text-sw-forest">{t('phdash.qty')}</Label>
                <Input
                  id="resp-qty"
                  type="number"
                  min={0}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder={t('pro3.pharm.qtyPlaceholder')}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="resp-price" className="text-base font-bold text-sw-forest">{t('phdash.price')} (₹)</Label>
                <Input
                  id="resp-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder={t('pro3.pharm.pricePlaceholder')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="resp-pickup" className="text-base font-bold text-sw-forest">{t('phdash.pickup')}</Label>
                <select
                  id="resp-pickup"
                  value={pickupTime}
                  onChange={(e) => setPickupTime(e.target.value)}
                  className="min-h-14 w-full rounded-full border border-sw-hairline bg-sw-card px-5 text-base text-sw-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                >
                  <option value="">—</option>
                  <option value="Within 1 hour">{t('fix3.timeSoon')}</option>
                  <option value="Today">{t('fix3.timeToday')}</option>
                  <option value="Tomorrow morning">{t('fix3.timeTomorrow')}</option>
                  {pickupTime && !['Within 1 hour', 'Today', 'Tomorrow morning'].includes(pickupTime) && (
                    <option value={pickupTime}>{pickupTime}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resp-delivery" className="text-base font-bold text-sw-forest">{t('phdash.deliveryTime')}</Label>
              <select
                id="resp-delivery"
                value={deliveryTime}
                onChange={(e) => setDeliveryTime(e.target.value)}
                className="min-h-14 w-full rounded-full border border-sw-hairline bg-sw-card px-5 text-base text-sw-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                <option value="">—</option>
                <option value="Within 1 hour">{t('fix3.timeSoon')}</option>
                <option value="Today">{t('fix3.timeToday')}</option>
                <option value="Tomorrow morning">{t('fix3.timeTomorrow')}</option>
                {deliveryTime && !['Within 1 hour', 'Today', 'Tomorrow morning'].includes(deliveryTime) && (
                  <option value={deliveryTime}>{deliveryTime}</option>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resp-notes" className="text-base font-bold text-sw-forest">{t('phdash.notes')}</Label>
              <Textarea
                id="resp-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('pro3.pharm.notesPlaceholder')}
                rows={3}
              />
            </div>

            <p aria-live="polite" className="flex flex-wrap items-center gap-2 text-base">
              <span className="font-bold text-sw-forest">{t('pharmv6.requests.yourResponse')}</span>
              <span className="inline-flex rounded-full bg-sw-forest px-3.5 py-1.5 font-bold text-sw-cream">
                {status === 'AVAILABLE' ? t('phdash.available') : status === 'PARTIALLY_AVAILABLE' ? t('phdash.partial') : status === 'CAN_SOURCE' ? t('phdash.canSource') : t('phdash.notAvailable')}
              </span>
              {quantity && <span className="inline-flex rounded-full bg-sw-mint px-3.5 py-1.5 font-bold tabular-nums text-sw-forest">{t('pro3.pharm.qtyLabel', { n: quantity })}</span>}
              {price && Number(price) > 0 && <span className="inline-flex rounded-full bg-sw-lime px-3.5 py-1.5 font-bold tabular-nums text-sw-forest">{formatINR(Number(toPaise(parseFloat(price) || 0)))}</span>}
              {pickupTime && <span className="inline-flex rounded-full bg-sw-sage px-3.5 py-1.5 font-bold text-sw-forest">{t('phdash.pickup')}: {pickupTime}</span>}
              {deliveryTime && <span className="inline-flex rounded-full bg-sw-sage px-3.5 py-1.5 font-bold text-sw-forest">{t('phdash.deliveryTime')}: {deliveryTime}</span>}
            </p>

            <div className="flex items-start gap-3 rounded-card border border-sw-lime bg-sw-mint px-4 py-3 text-base text-sw-forest">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
              <div>
                <Coins className="me-1 inline h-4 w-4" aria-hidden />
                {t('pro3.pharm.respondTipPrice')} <Bike className="mx-1 inline h-4 w-4" aria-hidden />
                {t('pro3.pharm.respondTipTime')}
              </div>
            </div>

            {formError && (
              <p role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-bold text-destructive">{formError}</p>
            )}
            <div className="sticky bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] z-10 ms-14 min-[600px]:ms-0 flex flex-wrap items-center gap-2 rounded-card border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] min-[600px]:bottom-6 justify-end">
              <Button variant="outline" onClick={() => editing ? setEditing(false) : setView('ph-requests')} disabled={submitting}>
                {t('common.cancel')}
              </Button>
              <ArrowButton onClick={handleSubmit} disabled={submitting}>
                {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Megaphone className="h-5 w-5" aria-hidden />}
                {t('pro3.pharm.sendResponse')}
              </ArrowButton>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
