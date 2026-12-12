'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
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
      toast.error('Please select a response status')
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
      toast.success('Response sent to patient')
      setView('ph-requests')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!id) return <EmptyState icon={Package} title="No request selected" actionLabel={t('common.back')} onAction={() => setView('ph-requests')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!request) return <EmptyState icon={Package} title="Request not found" actionLabel={t('common.back')} onAction={() => setView('ph-requests')} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          onClick={() => setView('ph-requests')}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
        >
          <ArrowLeft className="h-4 w-4" /> {t('common.back')}
        </button>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Request summary */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-primary" />
                {request.medicineName}
              </CardTitle>
              <CardDescription className="mt-1">
                Requested qty: {request.quantity} • Radius: {request.radiusKm} km
              </CardDescription>
            </div>
            <StatusBadge status={request.status} label={t(`req.status.${request.status}`) || request.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <User className="h-3 w-3" /> {request.patient?.user?.name || 'Patient'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Created {new Date(request.createdAt).toLocaleString()}
            </span>
            {request.expiresAt && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> Expires {new Date(request.expiresAt).toLocaleString()}
              </span>
            )}
            {request.prescriptionId && (
              <span className="inline-flex items-center gap-1 text-rose-700">
                <FileText className="h-3 w-3" /> Prescription attached
              </span>
            )}
          </div>
          {request.notes && (
            <div className="text-sm rounded-md bg-muted/40 px-3 py-2">{request.notes}</div>
          )}
        </CardContent>
      </Card>

      {/* Respond form or already-responded */}
      {myResponse ? (
        <Card className="border-emerald-300">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2 text-emerald-700">
              <Check className="h-4 w-4" />
              {t('phdash.responded')}
            </CardTitle>
            <CardDescription>You have already responded to this request.</CardDescription>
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
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                <div className="text-muted-foreground">Quantity</div>
                <div className="font-medium">{myResponse.quantity ?? '—'}</div>
              </div>
              <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                <div className="text-muted-foreground">Price</div>
                <div className="font-medium"><Currency amount={myResponse.price} /></div>
              </div>
              <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                <div className="text-muted-foreground">Pickup</div>
                <div className="font-medium">{myResponse.pickupTime || '—'}</div>
              </div>
              <div className="rounded-md bg-muted/40 px-2.5 py-1.5">
                <div className="text-muted-foreground">Delivery</div>
                <div className="font-medium">{myResponse.deliveryTime || '—'}</div>
              </div>
            </div>
            {myResponse.notes && (
              <div className="text-xs text-muted-foreground rounded-md bg-muted/30 px-2.5 py-1.5">
                <span className="font-medium">Note: </span>{myResponse.notes}
              </div>
            )}
            <Button variant="outline" size="sm" onClick={() => setView('ph-requests')}>
              {t('common.back')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Store className="h-4 w-4 text-primary" />
              Respond to this request
            </CardTitle>
            <CardDescription>
              Patients will see your response and can choose to order from you. Be prompt — first-quality responses win.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="resp-status">Status <span className="text-rose-600">*</span></Label>
                <Select value={status} onValueChange={(v) => setStatus(v as any)}>
                  <SelectTrigger id="resp-status">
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
                <Label htmlFor="resp-qty">{t('phdash.qty')}</Label>
                <Input
                  id="resp-qty"
                  type="number"
                  min={0}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="e.g. 10"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="resp-price">{t('phdash.price')} (₹)</Label>
                <Input
                  id="resp-price"
                  type="number"
                  min={0}
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="e.g. 120.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="resp-pickup">{t('phdash.pickup')}</Label>
                <Input
                  id="resp-pickup"
                  value={pickupTime}
                  onChange={(e) => setPickupTime(e.target.value)}
                  placeholder="e.g. 30 min"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resp-delivery">{t('phdash.deliveryTime')}</Label>
              <Input
                id="resp-delivery"
                value={deliveryTime}
                onChange={(e) => setDeliveryTime(e.target.value)}
                placeholder="e.g. 45 min"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resp-notes">{t('phdash.notes')}</Label>
              <Textarea
                id="resp-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any extra context for the patient (e.g. generic alternative available)"
                rows={3}
              />
            </div>

            <div className="flex flex-wrap gap-2 items-start text-xs text-muted-foreground bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              <AlertCircle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <Coins className="inline h-3 w-3 mr-1" />
                Lower price wins patient attention. <Bike className="inline h-3 w-3 mx-1" />
                Accurate delivery time helps patients plan. You can only respond once per request.
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setView('ph-requests')} disabled={submitting}>
                {t('common.cancel')}
              </Button>
              <Button onClick={handleSubmit} disabled={submitting}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
                Send response
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
