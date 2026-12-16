'use client'

// Pharmacy cold-chain panel (180-day Partition B): storage temperature
// logging (temp + optional photo), DISPATCH checkpoint evidence for an
// order (temp + photo required), and the quarantine queue with
// pharmacist RELEASE/DISCARD decisions. Excursions quarantine stock
// server-side; this UI never claims a badge — the patient badge is
// computed from the evidence chain only.

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Thermometer, Camera, AlertTriangle, RefreshCw, Loader2 } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmptyState, LoadingState } from '@/components/app/common/states'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'

interface QuarantineRow {
  id: string
  orderId: string | null
  medicineBatchId: string | null
  pharmacyStockId: string | null
  status: string
  reason: string
  createdAt: string
}

async function postMultipart(path: string, form: FormData) {
  const res = await fetch(`/api/v1${path}`, { method: 'POST', body: form, credentials: 'same-origin' })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Request failed') // server message preferred; fallback stays generic
  return json.data
}

export function PharmacyColdChain({ orderId }: { orderId?: string }) {
  const t = useT()
  const [tempC, setTempC] = React.useState('')
  const [medicineId, setMedicineId] = React.useState('')
  const [batchId, setBatchId] = React.useState('')
  const [photo, setPhoto] = React.useState<File | null>(null)
  const [dispatchTempC, setDispatchTempC] = React.useState('')
  const [dispatchPhoto, setDispatchPhoto] = React.useState<File | null>(null)
  const [queue, setQueue] = React.useState<QuarantineRow[]>([])
  const [loadingQueue, setLoadingQueue] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [rationale, setRationale] = React.useState<Record<string, string>>({})

  const loadQueue = React.useCallback(async () => {
    setLoadingQueue(true)
    try {
      const data = await api.get<{ items: QuarantineRow[] }>('/cold-chain/quarantine?status=QUARANTINED')
      setQueue(data.items || [])
    } catch {
      setQueue([]) // schema-pending / no pharmacy: panel stays honest, no fake rows
    } finally {
      setLoadingQueue(false)
    }
  }, [])

  React.useEffect(() => { loadQueue() }, [loadQueue])

  const logStorageTemp = async () => {
    const temp = Number(tempC)
    if (!Number.isFinite(temp)) return toast.error(t('coldChain.tempInvalid'))
    setBusy(true)
    try {
      const form = new FormData()
      form.append('tempC', String(temp))
      form.append('source', 'MANUAL')
      if (medicineId.trim()) form.append('medicineId', medicineId.trim())
      if (batchId.trim()) form.append('medicineBatchId', batchId.trim())
      if (photo) form.append('file', photo)
      const data = await postMultipart('/cold-chain/temp-logs', form)
      if (data.excursion) toast.error(t('coldChain.excursionQuarantined'))
      else toast.success(t('coldChain.tempLogged'))
      setTempC('')
      setPhoto(null)
      loadQueue()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const logDispatchEvidence = async () => {
    if (!orderId) return
    const temp = Number(dispatchTempC)
    if (!Number.isFinite(temp)) return toast.error(t('coldChain.tempInvalid'))
    if (!dispatchPhoto) return toast.error(t('coldChain.photoRequired'))
    setBusy(true)
    try {
      const form = new FormData()
      form.append('checkpoint', 'DISPATCH')
      form.append('tempC', String(temp))
      form.append('source', 'MANUAL')
      form.append('file', dispatchPhoto)
      const data = await postMultipart(`/cold-chain/orders/${orderId}/evidence`, form)
      if (data.excursion) toast.error(t('coldChain.excursionQuarantined'))
      else toast.success(t('coldChain.dispatchLogged'))
      setDispatchTempC('')
      setDispatchPhoto(null)
      loadQueue()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const decide = async (row: QuarantineRow, action: 'RELEASE' | 'DISCARD') => {
    const why = (rationale[row.id] || '').trim()
    if (!why) return toast.error(t('coldChain.rationaleRequired'))
    setBusy(true)
    try {
      await api.post(`/cold-chain/quarantine/${row.id}/decision`, { action, rationale: why })
      toast.success(action === 'RELEASE' ? t('coldChain.released') : t('coldChain.discarded'))
      loadQueue()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
        <CardHeader>
          <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.coldChainEyebrow')}</Eyebrow>
          <CardTitle className="mt-1 flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
            <Thermometer className="h-6 w-6 text-sw-olive" aria-hidden /> {t('coldChain.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-base leading-relaxed text-sw-muted">{t('coldChain.storageHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="cc-temp" className="text-sm font-extrabold text-sw-forest">{t('coldChain.temperatureC')}</Label>
              <Input id="cc-temp" inputMode="decimal" value={tempC}
                onChange={(e) => setTempC(e.target.value)} placeholder="5.0" className="text-lg font-bold tabular-nums" />
            </div>
            <div>
              <Label htmlFor="cc-photo" className="text-sm font-extrabold text-sw-forest">{t('coldChain.photoOptional')}</Label>
              <Input id="cc-photo" type="file" accept="image/*" capture="environment" 
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </div>
            <div>
              <Label htmlFor="cc-medicine" className="text-sm font-extrabold text-sw-forest">{t('coldChain.medicineId')}</Label>
              <Input id="cc-medicine" value={medicineId}
                onChange={(e) => setMedicineId(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="cc-batch" className="text-sm font-extrabold text-sw-forest">{t('coldChain.batchId')}</Label>
              <Input id="cc-batch" value={batchId}
                onChange={(e) => setBatchId(e.target.value)} />
            </div>
          </div>
          <ArrowButton onClick={logStorageTemp} disabled={busy || !tempC.trim()} className="w-full justify-between font-extrabold">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Thermometer className="h-5 w-5" aria-hidden />}
            {t('coldChain.logTemperature')}
          </ArrowButton>

          {orderId && (
            <div className="space-y-3 border-t border-sw-hairline pt-4">
              <p className="text-lg font-bold text-sw-forest">{t('coldChain.dispatchEvidence')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="cc-dispatch-temp" className="text-sm font-extrabold text-sw-forest">{t('coldChain.temperatureC')}</Label>
                  <Input id="cc-dispatch-temp" inputMode="decimal" value={dispatchTempC}
                    onChange={(e) => setDispatchTempC(e.target.value)} placeholder="5.0" className="text-lg font-bold tabular-nums" />
                </div>
                <div>
                  <Label htmlFor="cc-dispatch-photo" className="text-sm font-extrabold text-sw-forest">
                    <Camera className="me-1 inline h-4 w-4" aria-hidden />{t('coldChain.photoRequiredLabel')}
                  </Label>
                  <Input id="cc-dispatch-photo" type="file" accept="image/*" capture="environment" 
                    onChange={(e) => setDispatchPhoto(e.target.files?.[0] ?? null)} />
                </div>
              </div>
              <Button onClick={logDispatchEvidence} disabled={busy} variant="secondary" className="w-full">
                {t('coldChain.logDispatch')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
        <CardHeader>
          <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.quarantineEyebrow')}</Eyebrow>
          <CardTitle className="mt-1 flex items-center justify-between text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-6 w-6 text-sw-olive" aria-hidden /> {t('coldChain.quarantineQueue')}
              {queue.length > 0 && <Sticker tone="lime">{queue.length}</Sticker>}
            </span>
            <Button variant="ghost" size="sm" onClick={loadQueue} aria-label={t('common.refresh')}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loadingQueue ? (
            <LoadingState message={t('common.loading')} />
          ) : queue.length === 0 ? (
            <EmptyState icon={Thermometer} title={t('coldChain.quarantineEmpty')} message={t('pharmv2.quarantineEmptyHint')} />
          ) : (
            queue.map((row) => (
              <div key={row.id} className="space-y-3 rounded-[20px] border border-sw-olive bg-sw-card p-4 shadow-[inset_0_0_0_1px_var(--sw-olive)]">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="destructive">{t('coldChain.quarantined')}</Badge>
                  <span className="text-sm text-sw-muted">
                    {new Date(row.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-base leading-relaxed text-sw-forest">{row.reason}</p>
                <Input
                  placeholder={t('coldChain.rationalePlaceholder')}
                  value={rationale[row.id] || ''}
                  onChange={(e) => setRationale((r) => ({ ...r, [row.id]: e.target.value }))}
                  
                />
                <div className="flex gap-2">
                  <Button onClick={() => decide(row, 'RELEASE')} disabled={busy} arrowChip className="flex-1 justify-between font-extrabold">
                    {t('coldChain.release')}
                  </Button>
                  <Button onClick={() => decide(row, 'DISCARD')} disabled={busy} variant="outline" className="flex-1 font-bold text-destructive hover:bg-destructive/10">
                    {t('coldChain.discard')}
                  </Button>
                </div>
                <p className="text-sm text-sw-muted">{t('coldChain.releaseNoBadge')}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
