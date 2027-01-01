'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useRealtimeRequests } from '@/components/app/realtime-provider'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ArrowLeft,
  Megaphone,
  MapPin,
  Clock,
  MessageCircle,
  Store,
  RefreshCw,
  Loader2,
  Check,
  ShoppingCart,
  Coins,
  Bike,
} from 'lucide-react'
import { StatusBadge, Currency, Freshness } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, ShowMore, fmtDateTime, safeNumber, statusLabel, tOr, useInFlightGuard, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'
import { BackButton } from '@/components/design/back-button'

interface PharmacyResponse {
  id: string
  requestId: string
  pharmacyId: string
  pharmacy: { name: string; city: string | null; address: string; rating?: number }
  status: string
  quantity: number | null
  price: number | null
  pickupTime: string | null
  deliveryTime: string | null
  notes: string | null
  createdAt: string
  expiresAt: string | null
  selected: boolean
  // Product-60d ranking (price/distance/response-time/rating)
  rank?: number | null
  rankScore?: number | null
  distanceKm?: number | null
}

interface MedicineRequest {
  id: string
  medicineName: string
  medicineId: string | null
  // Server-authoritative; absent on old payloads = treat as Rx (fail closed).
  prescriptionRequired?: boolean
  schedule?: string | null
  quantity: number
  status: string
  radiusKm: number
  notes: string | null
  createdAt: string
  expiresAt: string | null
  responseDueAt?: string | null
  broadcast?: {
    targetCount: number
    respondedCount: number
    responseDueAt: string | null
    slaMinutes: number
    slaBreached: boolean
  }
  responses: PharmacyResponse[]
}

type SortKey = 'recommended' | 'price' | 'eta' | 'rating'

const ELIGIBLE_STATUSES = ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'CAN_SOURCE']

export function RequestDetail() {
  const t = useT()
  const guard = useInFlightGuard()
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const [request, setRequest] = React.useState<MedicineRequest | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [sortBy, setSortBy] = React.useState<SortKey>('recommended')
  const [selecting, setSelecting] = React.useState<string | null>(null)
  const visible = useVisibleCount(12, sortBy)

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ request: MedicineRequest }>(`/medicine-requests/${id}`)
      setRequest(data.request || null)
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  React.useEffect(() => { load() }, [load])

  const onRtUpdate = React.useCallback(() => {
    load()
  }, [load])
  useRealtimeRequests(onRtUpdate)

  const handleSelect = async (resp: PharmacyResponse) => {
    if (!request) return
    if (!guard.tryStart(String(resp.id))) return
    setSelecting(resp.id)
    try {
      if (resp.price == null || !Number.isFinite(resp.price) || resp.price <= 0) {
        toast.error(t('pat2.request.priceUnavailable'))
        return
      }
      await api.post(`/medicine-requests/${id}/select`, { responseId: resp.id })
      const unitPrice = resp.price
      const qty = Math.max(1, safeNumber(request.quantity, 1) || 1)
      addToCart({
        pharmacyId: resp.pharmacyId,
        pharmacyName: resp.pharmacy?.name || '',
        medicineId: request.medicineId || undefined,
        medicineName: request.medicineName,
        quantity: qty,
        price: unitPrice,
        prescriptionRequired: request.prescriptionRequired !== false,
      })
      toast.success(t('pat.addedCompleteCheckout'))
      setView('cart')
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end(); setSelecting(null)
    }
  }

  if (!id) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <EmptyArt kind="search" title={t('pat.noRequestSelected')} action={<BackButton onClick={() => setView('request-list')}>{t('common.back')}</BackButton>} />
    </div>
  )
  if (loading && !request) return <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8"><DesignLoadingState label={t('common.loading')} rows={3} /></div>
  if (error && !request) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <DesignErrorState title={t('common.error')} description={error} action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>} />
    </div>
  )
  if (!request) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <EmptyArt kind="search" title={t('pat.requestNotFound')} action={<BackButton onClick={() => setView('request-list')}>{t('common.back')}</BackButton>} />
    </div>
  )

  const responses = (request.responses || [])
    .filter((r) => r)
    .sort((a, b) => {
      if (sortBy === 'recommended') {
        // Server ranking: price + distance + response time + rating.
        if (a.rank == null) return 1
        if (b.rank == null) return -1
        return a.rank - b.rank
      }
      if (sortBy === 'price') {
        if (a.price == null) return 1
        if (b.price == null) return -1
        return a.price - b.price
      }
      if (sortBy === 'eta') {
        const aEta = a.deliveryTime ? parseInt(a.deliveryTime) : 999
        const bEta = b.deliveryTime ? parseInt(b.deliveryTime) : 999
        return aEta - bEta
      }
      return 0
    })

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <BackButton onClick={() => setView('request-list')}>{t('common.back')}</BackButton>

      {/* Request summary */}
      <Card variant="forest" className="p-focal border-0 shadow-none">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Eyebrow tone="lime">{t('pat2.request.eyebrow')}</Eyebrow>
              <CardTitle className="mt-2 flex items-center gap-3 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-cream">
                <Megaphone className="h-8 w-8 shrink-0 text-sw-lime" aria-hidden />
                {request.medicineName}
              </CardTitle>
              <CardDescription className="mt-2 text-base text-sw-cream/85">
                {request.radiusKm >= 10000 ? `${t('pro3.pharm.requestedQty', { n: request.quantity })} • ${t('parchi.radiusIndia')}` : t('pat2.request.qtyRadius', { qty: request.quantity, km: Math.max(50, request.radiusKm) })}
              </CardDescription>
            </div>
            <StatusBadge status={request.status} label={statusLabel(t, 'req.status', request.status)} />
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-base text-sw-cream/85">
            <span className="inline-flex items-center gap-2">
              <Clock className="h-5 w-5 shrink-0" aria-hidden /> {t('pat2.request.created', { date: fmtDateTime(request.createdAt) })}
            </span>
            {request.expiresAt && (
              <span className="inline-flex items-center gap-2">
                <Clock className="h-5 w-5 shrink-0" aria-hidden /> {t('pat2.request.expires', { date: fmtDateTime(request.expiresAt) })}
              </span>
            )}
            {request.broadcast && (
              <span className="inline-flex items-center gap-2">
                <Store className="h-5 w-5 shrink-0" aria-hidden />
                {request.broadcast.targetCount > 0
                  ? t('pat2.request.broadcastSent', {
                      targets: request.broadcast.targetCount,
                      responded: request.broadcast.respondedCount,
                    })
                  : t('pat2.request.broadcastNone')}
              </span>
            )}
            {request.broadcast?.responseDueAt && responses.length === 0 && (
              <span className="inline-flex items-center gap-2">
                <Clock className="h-5 w-5 shrink-0" aria-hidden />
                {request.broadcast.slaBreached
                  ? t('pat2.request.slaBreached')
                  : t('pat2.request.slaDue', {
                      time: fmtDateTime(request.broadcast.responseDueAt),
                    })}
              </span>
            )}
          </div>
          {request.notes && (
            <div className="rounded-card bg-white/10 px-5 py-4 text-base leading-relaxed text-sw-cream">{request.notes}</div>
          )}
        </CardContent>
      </Card>

      {/* Responses */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Eyebrow>{t('pat2.request.offersEyebrow')}</Eyebrow>
            <h2 className="mt-2 flex items-center gap-2 text-xl font-semibold tracking-tight text-sw-forest sm:text-2xl">
              <MessageCircle className="h-7 w-7 text-sw-olive" aria-hidden />
              {t('req.responses')} ({responses.length})
            </h2>
          </div>
          {responses.length > 1 && (
            <div className="flex items-center gap-2 text-base">
              <Label htmlFor="request-sort" className="text-base font-normal text-sw-muted">{t('pat.sortBy')}</Label>
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
                <SelectTrigger id="request-sort" className="min-h-12 w-full rounded-full min-[480px]:w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recommended">{t('pat2.request.sortRecommended')}</SelectItem>
                  <SelectItem value="price">{t('pat.lowestPrice')}</SelectItem>
                  <SelectItem value="eta">{t('pat.fastestEta')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {responses.length === 0 ? (
          <EmptyArt kind="search"
           
            title={t('req.noResponses')}
            sub={t('pat2.request.noResponsesMsg')}
          />
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {responses.slice(0, visible.count).map((r) => {
              const eligible = ELIGIBLE_STATUSES.includes(r.status)
              return (
                <Card key={r.id} variant={r.selected ? 'sage' : 'default'} className={r.selected ? 'border-sw-forest' : ''}>
                  <CardContent className="space-y-4 p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                            <Store className="h-6 w-6" />
                          </span>
                          <div className="min-w-0 break-words text-lg font-semibold text-sw-ink">{r.pharmacy?.name || ''}</div>
                          {r.selected && (
                            <Sticker tone="forest">
                              <Check aria-hidden />{t('pat.selected')}
                            </Sticker>
                          )}
                          {r.rank === 1 && !r.selected && (
                            <Sticker tone="lime">{t('pat2.request.bestOption')}</Sticker>
                          )}
                          {r.rank != null && r.rank > 1 && (
                            <span className="text-sm font-medium text-sw-muted">#{r.rank}</span>
                          )}
                          {r.distanceKm != null && Number.isFinite(r.distanceKm) && (
                            <span className="text-sm text-sw-muted">{t('pat2.request.distanceKm', { km: r.distanceKm.toFixed(1) })}</span>
                          )}
                        </div>
                        <div className="mt-2 flex items-center gap-1.5 text-sm text-sw-muted">
                          <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                          <span className="truncate">
                            {r.pharmacy?.address || ''}{r.pharmacy?.city ? `, ${r.pharmacy.city}` : ''}
                          </span>
                        </div>
                      </div>
                      <StatusBadge status={r.status} label={
                        r.status === 'AVAILABLE' ? t('med.available') :
                        r.status === 'PARTIALLY_AVAILABLE' ? t('pat2.request.partial') :
                        r.status === 'CAN_SOURCE' ? t('med.canSource') :
                        r.status === 'NOT_AVAILABLE' ? t('pat.notAvailable') :
                        statusLabel(t, 'req.response', r.status)
                      } />
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="rounded-card bg-sw-sage px-4 py-3">
                        <div className="text-sm text-sw-muted">{t('req.quantity')}</div>
                        <div className="mt-0.5 text-base font-semibold text-sw-ink">{r.quantity ?? '—'}</div>
                      </div>
                      <div className="rounded-card bg-sw-mint px-4 py-3">
                        <div className="text-sm text-sw-muted">{t('med.price')}</div>
                        <div className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-sw-forest"><Currency amount={safeNumber(r.price)} /></div>
                      </div>
                      <div className="rounded-card bg-sw-sage px-4 py-3">
                        <div className="text-sm text-sw-muted">{t('order.fulfilment.PICKUP')}</div>
                        <div className="mt-0.5 text-base font-semibold text-sw-ink">{r.pickupTime || '—'}</div>
                      </div>
                      <div className="rounded-card bg-sw-sage px-4 py-3">
                        <div className="text-sm text-sw-muted">{t('order.fulfilment.DELIVERY')}</div>
                        <div className="mt-0.5 text-base font-semibold text-sw-ink">{r.deliveryTime || '—'}</div>
                      </div>
                    </div>

                    {r.notes && (
                      <div className="rounded-card bg-sw-sage px-4 py-3 text-base text-sw-muted">
                        <span className="font-medium">{t('pat.noteLabel')} </span>{r.notes}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sw-hairline pt-4">
                      <Freshness updatedAt={r.createdAt} />
                      {eligible && !r.selected && (
                        <ArrowButton
                          size="sm"
                          onClick={() => handleSelect(r)}
                          disabled={selecting === r.id}
                        >
                          <span className="inline-flex items-center gap-2">
                            {selecting === r.id ? (
                              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                            ) : (
                              <ShoppingCart className="h-5 w-5" aria-hidden />
                            )}
                            {t('req.createOrder')}
                          </span>
                        </ArrowButton>
                      )}
                      {eligible && r.selected && (
                        <ArrowButton size="sm" variant="outline" onClick={() => setView('cart')}>
                          <span className="inline-flex items-center gap-2">
                            <ShoppingCart className="h-5 w-5" aria-hidden />{t('pat.goToCart')}
                          </span>
                        </ArrowButton>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
        <ShowMore shown={Math.min(visible.count, responses.length)} total={responses.length}
          onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
          countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, responses.length)} of ${responses.length}`, { shown: Math.min(visible.count, responses.length), total: responses.length })} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button variant="ghost" size="sm" onClick={load}>
          <RefreshCw className="h-5 w-5" aria-hidden />
          {t('common.refresh')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setView('request-create')}>
          <Megaphone className="h-5 w-5" aria-hidden />{t('pat.newRequest')}
        </Button>
      </div>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-sm text-sw-muted">
        <Coins className="h-4 w-4 shrink-0" aria-hidden /> {t('pat.lowestPriceWins')}
        <Bike className="ms-3 h-4 w-4 shrink-0" aria-hidden /> {t('pat.deliveryTimeCommitment')}
      </p>
    </div>
  )
}
