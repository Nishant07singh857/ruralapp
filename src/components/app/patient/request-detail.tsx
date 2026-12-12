'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useRealtimeRequests } from '@/components/app/realtime-provider'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  ArrowLeft, Megaphone, MapPin, Clock, MessageCircle, Store, RefreshCw,
  Loader2, Package, Check, ShoppingCart, Coins, Bike,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const [request, setRequest] = React.useState<MedicineRequest | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [sortBy, setSortBy] = React.useState<SortKey>('recommended')
  const [selecting, setSelecting] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ request: MedicineRequest }>(`/medicine-requests/${id}`)
      setRequest(data.request)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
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
    setSelecting(resp.id)
    try {
      await api.post(`/medicine-requests/${id}/select`, { responseId: resp.id })
      const unitPrice = resp.price ?? 0
      const qty = Math.max(1, request.quantity)
      addToCart({
        pharmacyId: resp.pharmacyId,
        pharmacyName: resp.pharmacy.name,
        medicineId: request.medicineId || undefined,
        medicineName: request.medicineName,
        quantity: qty,
        price: unitPrice,
        prescriptionRequired: false,
      })
      toast.success(t('pat.addedCompleteCheckout'))
      setView('cart')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSelecting(null)
    }
  }

  if (!id) return <EmptyState icon={Package} title={t('pat.noRequestSelected')} actionLabel={t('common.back')} onAction={() => setView('request-list')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!request) return <EmptyState icon={Package} title={t('pat.requestNotFound')} actionLabel={t('common.back')} onAction={() => setView('request-list')} />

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
    <div className="space-y-4 pb-4">
      <button
        onClick={() => setView('request-list')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
      >
        <ArrowLeft className="h-4 w-4" /> {t('common.back')}
      </button>

      {/* Request summary */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-primary" />
                {request.medicineName}
              </CardTitle>
              <CardDescription>Qty: {request.quantity} • Radius: {request.radiusKm} km</CardDescription>
            </div>
            <StatusBadge status={request.status} label={t(`req.status.${request.status}`) || request.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Created {new Date(request.createdAt).toLocaleString()}
            </span>
            {request.expiresAt && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> Expires {new Date(request.expiresAt).toLocaleString()}
              </span>
            )}
            {request.broadcast && (
              <span className="inline-flex items-center gap-1">
                <Store className="h-3 w-3" />
                {/* Hindi-first literals pending i18n keys (worker B) */}
                {request.broadcast.targetCount > 0
                  ? `${request.broadcast.targetCount} नज़दीकी फार्मेसी को भेजा गया • ${request.broadcast.respondedCount} जवाब आए`
                  : 'आस-पास कोई सत्यापित फार्मेसी नहीं मिली'}
              </span>
            )}
            {request.broadcast?.responseDueAt && responses.length === 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {request.broadcast.slaBreached
                  ? 'जवाब का समय (30 मिनट) निकल गया — फिर भी जवाब आ सकते हैं'
                  : `फार्मेसी को ${new Date(request.broadcast.responseDueAt).toLocaleTimeString()} तक जवाब देना है`}
              </span>
            )}
          </div>
          {request.notes && (
            <div className="text-sm rounded-md bg-muted/40 px-3 py-2">{request.notes}</div>
          )}
        </CardContent>
      </Card>

      {/* Responses */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-primary" />
            {t('req.responses')} ({responses.length})
          </h2>
          {responses.length > 1 && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">{t('pat.sortBy')}</span>
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
                <SelectTrigger size="sm" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recommended">सबसे अच्छा (कीमत + दूरी)</SelectItem>
                  <SelectItem value="price">{t('pat.lowestPrice')}</SelectItem>
                  <SelectItem value="eta">{t('pat.fastestEta')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {responses.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title={t('req.noResponses')}
            message="Pharmacies will respond shortly. This view updates live."
          />
        ) : (
          <div className="space-y-3">
            {responses.map((r) => {
              const eligible = ELIGIBLE_STATUSES.includes(r.status)
              return (
                <Card key={r.id} className={r.selected ? 'border-primary' : ''}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <Store className="h-4 w-4 text-primary" />
                          <div className="font-semibold truncate">{r.pharmacy.name}</div>
                          {r.selected && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-primary">
                              <Check className="h-3 w-3" />{t('pat.selected')}</span>
                          )}
                          {r.rank === 1 && !r.selected && (
                            <span className="text-[11px] font-medium text-primary">सबसे अच्छा विकल्प</span>
                          )}
                          {r.rank != null && r.rank > 1 && (
                            <span className="text-[11px] text-muted-foreground">#{r.rank}</span>
                          )}
                          {r.distanceKm != null && (
                            <span className="text-[11px] text-muted-foreground">{r.distanceKm.toFixed(1)} km दूर</span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <MapPin className="h-3 w-3" />
                          <span className="truncate">
                            {r.pharmacy.address}{r.pharmacy.city ? `, ${r.pharmacy.city}` : ''}
                          </span>
                        </div>
                      </div>
                      <StatusBadge status={r.status} label={
                        r.status === 'AVAILABLE' ? t('med.available') :
                        r.status === 'PARTIALLY_AVAILABLE' ? 'Partial' :
                        r.status === 'CAN_SOURCE' ? t('med.canSource') :
                        r.status === 'NOT_AVAILABLE' ? t('pat.notAvailable') :
                        r.status
                      } />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                        <div className="text-muted-foreground">{t('req.quantity')}</div>
                        <div className="font-medium">{r.quantity ?? '—'}</div>
                      </div>
                      <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                        <div className="text-muted-foreground">{t('med.price')}</div>
                        <div className="font-medium"><Currency amount={r.price} /></div>
                      </div>
                      <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                        <div className="text-muted-foreground">{t('order.fulfilment.PICKUP')}</div>
                        <div className="font-medium">{r.pickupTime || '—'}</div>
                      </div>
                      <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                        <div className="text-muted-foreground">{t('order.fulfilment.DELIVERY')}</div>
                        <div className="font-medium">{r.deliveryTime || '—'}</div>
                      </div>
                    </div>

                    {r.notes && (
                      <div className="text-xs text-muted-foreground rounded-md bg-muted/30 px-2.5 py-1.5">
                        <span className="font-medium">{t('pat.noteLabel')} </span>{r.notes}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Freshness updatedAt={r.createdAt} />
                      {eligible && !r.selected && (
                        <Button
                          size="sm"
                          onClick={() => handleSelect(r)}
                          disabled={selecting === r.id}
                        >
                          {selecting === r.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShoppingCart className="h-3.5 w-3.5" />
                          )}
                          {t('req.createOrder')}
                        </Button>
                      )}
                      {eligible && r.selected && (
                        <Button size="sm" variant="outline" onClick={() => setView('cart')}>
                          <ShoppingCart className="h-3.5 w-3.5" />{t('pat.goToCart')}</Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      <div className="flex justify-between items-center pt-2">
        <Button variant="ghost" size="sm" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
        <Button variant="outline" size="sm" onClick={() => setView('request-create')}>
          <Megaphone className="h-3.5 w-3.5" />{t('pat.newRequest')}</Button>
      </div>

      <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-1">
        <Coins className="h-3 w-3" /> {t('pat.lowestPriceWins')} <Bike className="h-3 w-3 ml-2" /> {t('pat.deliveryTimeCommitment')}
      </p>
    </div>
  )
}
