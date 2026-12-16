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
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  ArrowLeft, Megaphone, Clock, User, FileText, RefreshCw,
  Loader2, Package, Coins, Bike, Store, Check, AlertCircle,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'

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
      setError(e.message)
      toast.error(e.message)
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

  const handleSubmit = async () => {
    if (!id || !pharmacyId) return
    if (!status) {
      toast.error(t('pro3.pharm.selectStatus'))
      return
    }
    setSubmitting(true)
    try {
      await api.post(`/medicine-requests/${id}/responses`, {
        status,
        quantity: quantity || undefined,
        price: price ? Number(toPaise(parseFloat(price) || 0)) : undefined,
        pickupTime: pickupTime || undefined,
        deliveryTime: deliveryTime || undefined,
        notes: notes || undefined,
      })
      toast.success(t('pro3.pharm.responseSent'))
      setView('ph-requests')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!id) return <EmptyState icon={Package} title={t('pro3.pharm.noRequestSelected')} actionLabel={t('common.back')} onAction={() => setView('ph-requests')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!request) return <EmptyState icon={Package} title={t('pro3.pharm.requestNotFound')} actionLabel={t('common.back')} onAction={() => setView('ph-requests')} />

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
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
      <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.requestEyebrow')}</Eyebrow>
              <CardTitle className="mt-1 flex items-center gap-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Megaphone className="h-7 w-7 shrink-0 text-sw-olive" aria-hidden />
                {request.medicineName}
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
              <Clock className="h-4 w-4" aria-hidden /> {t('pro3.pharm.createdAt', { date: new Date(request.createdAt).toLocaleString() })}
            </span>
            {request.expiresAt && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-4 w-4" aria-hidden /> {t('pro3.pharm.expiresAt', { date: new Date(request.expiresAt).toLocaleString() })}
              </span>
            )}
            {request.prescriptionId && (
              <span className="inline-flex items-center gap-1 text-destructive">
                <FileText className="h-4 w-4" aria-hidden /> {t('pro3.pharm.rxAttached')}
              </span>
            )}
          </div>
          {request.notes && (
            <div className="rounded-[20px] bg-sw-sage px-4 py-3 text-base">{request.notes}</div>
          )}
        </CardContent>
      </Card>

      {/* Respond form or already-responded */}
      {myResponse ? (
        <Card className="rounded-[22px] border-sw-lime bg-sw-mint shadow-none">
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
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.quantity')}</div>
                <div className="text-xl font-extrabold tabular-nums text-sw-forest">{myResponse.quantity ?? '—'}</div>
              </div>
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.price')}</div>
                <div className="text-xl font-extrabold tabular-nums text-sw-forest"><Currency amount={myResponse.price} /></div>
              </div>
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.pickup')}</div>
                <div className="font-bold">{myResponse.pickupTime || '—'}</div>
              </div>
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.delivery')}</div>
                <div className="font-bold">{myResponse.deliveryTime || '—'}</div>
              </div>
            </div>
            {myResponse.notes && (
              <div className="rounded-[20px] bg-sw-card px-4 py-3 text-base text-sw-muted">
                <span className="font-semibold">{t('pro3.pharm.notesLabel')} </span>{myResponse.notes}
              </div>
            )}
            <Button variant="outline" size="sm" onClick={() => setView('ph-requests')}>
              {t('common.back')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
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
              <div className="space-y-1.5">
                <Label htmlFor="resp-status" className="text-sm font-extrabold text-sw-forest">{t('pro3.pharm.status')} <span className="text-destructive">*</span></Label>
                <Select value={status} onValueChange={(v) => setStatus(v as any)}>
                  <SelectTrigger id="resp-status" className="min-h-14 rounded-full text-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AVAILABLE">{t('phdash.available')}</SelectItem>
                    <SelectItem value="PARTIALLY_AVAILABLE">{t('phdash.partial')}</SelectItem>
                    <SelectItem value="CAN_SOURCE">{t('phdash.canSource')}</SelectItem>
                    <SelectItem value="NOT_AVAILABLE">{t('phdash.notAvailable')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="resp-qty" className="text-sm font-extrabold text-sw-forest">{t('phdash.qty')}</Label>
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
                <Label htmlFor="resp-price" className="text-sm font-extrabold text-sw-forest">{t('phdash.price')} (₹)</Label>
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
                <Label htmlFor="resp-pickup" className="text-sm font-extrabold text-sw-forest">{t('phdash.pickup')}</Label>
                <Input
                  id="resp-pickup"
                  value={pickupTime}
                  onChange={(e) => setPickupTime(e.target.value)}
                  placeholder={t('pro3.pharm.pickupPlaceholder')}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resp-delivery" className="text-sm font-extrabold text-sw-forest">{t('phdash.deliveryTime')}</Label>
              <Input
                id="resp-delivery"
                value={deliveryTime}
                onChange={(e) => setDeliveryTime(e.target.value)}
                placeholder={t('pro3.pharm.deliveryPlaceholder')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resp-notes" className="text-sm font-extrabold text-sw-forest">{t('phdash.notes')}</Label>
              <Textarea
                id="resp-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('pro3.pharm.notesPlaceholder')}
                rows={3}
              />
            </div>

            <div className="flex items-start gap-3 rounded-[20px] border border-sw-lime bg-sw-mint px-4 py-3 text-base text-sw-forest">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
              <div>
                <Coins className="me-1 inline h-4 w-4" aria-hidden />
                {t('pro3.pharm.respondTipPrice')} <Bike className="mx-1 inline h-4 w-4" aria-hidden />
                {t('pro3.pharm.respondTipTime')}
              </div>
            </div>

            <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-[22px] border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] min-[600px]:bottom-6 justify-end">
              <Button variant="outline" onClick={() => setView('ph-requests')} disabled={submitting}>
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
