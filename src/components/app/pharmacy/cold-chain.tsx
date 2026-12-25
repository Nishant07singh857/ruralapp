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
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { AgePill, EmptyArt, SkeletonRows, Timeline, fmtDateTime, rise } from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { useInFlightGuard } from './pharmacy-utils'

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
  const [queueError, setQueueError] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [rationale, setRationale] = React.useState<Record<string, string>>({})
  const { confirm, confirmDialog } = useConfirm()
  const guard = useInFlightGuard()

  const loadQueue = React.useCallback(async () => {
    setLoadingQueue(true)
    try {
      const data = await api.get<{ items: QuarantineRow[] }>('/cold-chain/quarantine?status=QUARANTINED')
      setQueue(data.items || [])
      setQueueError(false)
    } catch {
      // Fetch fail != khaali queue: purane rows rakho, error dikhao.
      setQueueError(true)
    } finally {
      setLoadingQueue(false)
    }
  }, [])

  React.useEffect(() => { loadQueue() }, [loadQueue])

  const validTemp = (v: string) => {
    const n = Number(v)
    return v.trim() !== '' && Number.isFinite(n) && n >= -30 && n <= 50 ? n : null
  }
  const validPhoto = (f: File | null) => !f || (f.type.startsWith('image/') && f.size <= 8 * 1024 * 1024)

  const logStorageTemp = async () => {
    const temp = validTemp(tempC)
    if (temp == null) return toast.error(t('fix3.tempRange'))
    if (!validPhoto(photo)) return toast.error(t('fix3.photoTooBig'))
    if (!guard.acquire('cc-storage')) return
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
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      setBusy(false); guard.release('cc-storage')
    }
  }

  const logDispatchEvidence = async () => {
    if (!orderId) return
    const temp = validTemp(dispatchTempC)
    if (temp == null) return toast.error(t('fix3.tempRange'))
    if (!dispatchPhoto) return toast.error(t('coldChain.photoRequired'))
    if (!validPhoto(dispatchPhoto)) return toast.error(t('fix3.photoTooBig'))
    if (!guard.acquire('cc-dispatch')) return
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
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      setBusy(false); guard.release('cc-dispatch')
    }
  }

  const decide = async (row: QuarantineRow, action: 'RELEASE' | 'DISCARD') => {
    const why = (rationale[row.id] || '').trim()
    if (!why) return toast.error(t('coldChain.rationaleRequired'))
    if (!guard.acquire(`cc-decide:${row.id}`)) return
    try {
      // Release/discard are irreversible stock decisions — confirm
      // first (shared accessible dialog), discard styled destructive.
      const ok = await confirm(
        action === 'RELEASE' ? t('pharmv8.coldChainReleaseConfirm') : t('pharmv8.coldChainDiscardConfirm'),
        { confirmLabel: action === 'RELEASE' ? t('coldChain.release') : t('coldChain.discard'), destructive: action === 'DISCARD' },
      )
      if (!ok) return
      setBusy(true)
      await api.post(`/cold-chain/quarantine/${row.id}/decision`, { action, rationale: why })
      toast.success(action === 'RELEASE' ? t('coldChain.released') : t('coldChain.discarded'))
      loadQueue()
    } catch (e: any) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      setBusy(false); guard.release(`cc-decide:${row.id}`)
    }
  }

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 min-[600px]:pb-6">
      <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
        <CardHeader>
          <Eyebrow className="text-sm font-bold">{t('pro3.pharm.coldChainEyebrow')}</Eyebrow>
          <CardTitle className="mt-1 flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
            <Thermometer className="h-6 w-6 text-sw-olive" aria-hidden /> {t('coldChain.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-base leading-relaxed text-sw-muted">{t('coldChain.storageHint')}</p>
            <p aria-live="polite" className="inline-flex items-baseline gap-1 rounded-full bg-sw-mint px-4 py-2 text-sw-forest">
              <Thermometer className="h-5 w-5 self-center" aria-hidden />
              <span className="text-2xl font-bold tabular-nums">{tempC.trim() && Number.isFinite(Number(tempC)) ? Number(tempC).toFixed(1) : '—'}</span>
              <span className="font-bold">°C</span>
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="cc-temp" className="text-base font-bold text-sw-forest">{t('coldChain.temperatureC')}</Label>
              <Input id="cc-temp" inputMode="decimal" value={tempC}
                onChange={(e) => setTempC(e.target.value)} placeholder="5.0" className="min-h-14 rounded-full bg-sw-card px-5 text-lg font-bold tabular-nums" />
            </div>
            <div>
              <Label htmlFor="cc-photo" className="text-base font-bold text-sw-forest">{t('coldChain.photoOptional')}</Label>
              <Input id="cc-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
                className="min-h-14 rounded-full border-input bg-sw-cream px-5 py-2 text-base file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-bold file:text-sw-cream"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
              {photo && <p className="mt-1 truncate text-sm font-bold text-sw-forest">{photo.name}</p>}
            </div>
            <div>
              <Label htmlFor="cc-medicine" className="text-base font-bold text-sw-forest">{t('coldChain.medicineId')}</Label>
              <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base" id="cc-medicine" value={medicineId}
                onChange={(e) => setMedicineId(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="cc-batch" className="text-base font-bold text-sw-forest">{t('coldChain.batchId')}</Label>
              <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base" id="cc-batch" value={batchId}
                onChange={(e) => setBatchId(e.target.value)} />
            </div>
          </div>
          <ArrowButton onClick={logStorageTemp} disabled={busy || !tempC.trim()} className="w-full justify-between font-bold">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Thermometer className="h-5 w-5" aria-hidden />}
            {t('coldChain.logTemperature')}
          </ArrowButton>

          {orderId && (
            <div className="space-y-3 border-t border-sw-hairline pt-4">
              <p className="text-lg font-semibold text-sw-forest">{t('coldChain.dispatchEvidence')}</p>
              <Timeline
                steps={[
                  { label: t('coldChain.logTemperature'), state: 'done' },
                  { label: t('coldChain.dispatchEvidence'), state: 'current' },
                  { label: t('coldChain.handoverTitle'), state: 'upcoming' },
                ]}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="cc-dispatch-temp" className="text-base font-bold text-sw-forest">{t('coldChain.temperatureC')}</Label>
                  <Input id="cc-dispatch-temp" inputMode="decimal" value={dispatchTempC}
                    onChange={(e) => setDispatchTempC(e.target.value)} placeholder="5.0" className="min-h-14 rounded-full bg-sw-card px-5 text-lg font-bold tabular-nums" />
                </div>
                <div>
                  <Label htmlFor="cc-dispatch-photo" className="text-base font-bold text-sw-forest">
                    <Camera className="me-1 inline h-4 w-4" aria-hidden />{t('coldChain.photoRequiredLabel')}
                  </Label>
                  <Input id="cc-dispatch-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
                    className="min-h-14 rounded-full border-input bg-sw-cream px-5 py-2 text-base file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-bold file:text-sw-cream"
                    onChange={(e) => setDispatchPhoto(e.target.files?.[0] ?? null)} />
              {dispatchPhoto && <p className="mt-1 truncate text-sm font-bold text-sw-forest">{dispatchPhoto.name}</p>}
                </div>
              </div>
              <Button onClick={logDispatchEvidence} disabled={busy} variant="secondary" className="rounded-full w-full">
                {t('coldChain.logDispatch')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
        <CardHeader>
          <Eyebrow className="text-sm font-bold">{t('pro3.pharm.quarantineEyebrow')}</Eyebrow>
          <CardTitle className="mt-1 flex items-center justify-between text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-6 w-6 text-sw-olive" aria-hidden /> {t('coldChain.quarantineQueue')}
              {queue.length > 0 && <Sticker tone="lime">{queue.length}</Sticker>}
            </span>
            <Button variant="ghost" size="sm" onClick={loadQueue} disabled={loadingQueue} aria-busy={loadingQueue || undefined} aria-label={t('common.refresh')} className="rounded-full min-h-12 min-w-12">
              <RefreshCw className={loadingQueue ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {queue.length >= 100 && (
            <p className="rounded-full bg-sw-mint px-4 py-2 text-sm font-semibold text-sw-forest">{t('pharmv7.list.cappedLatest', { n: queue.length })}</p>
          )}
          {loadingQueue ? (
            <SkeletonRows label={t('common.loading')} rows={2} />
          ) : queueError && queue.length === 0 ? (
            <div role="alert" className="space-y-3 text-center">
              <p className="text-base font-semibold text-destructive">{t('common.error')}</p>
              <button type="button" onClick={() => void loadQueue()} className="min-h-12 rounded-full border border-input bg-sw-card px-5 text-base font-bold text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                {t('common.retry')}
              </button>
            </div>
          ) : queue.length === 0 ? (
            <EmptyArt kind="coldchain" title={t('coldChain.quarantineEmpty')} sub={t('pharmv2.quarantineEmptyHint')} />
          ) : (
            queue.map((row, idx) => (
              <div key={row.id} {...rise(idx)} className="ph-rowcard motion-safe:animate-slide-up-fade space-y-3 rounded-[20px] border border-destructive/50 bg-sw-card p-4 shadow-[inset_0_0_0_1px_var(--destructive)]">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="destructive">{t('coldChain.quarantined')}</Badge>
                  <span className="flex flex-wrap items-center gap-2 text-sm text-sw-muted">
                    <AgePill t={t} iso={row.createdAt} />
                    {fmtDateTime(row.createdAt)}
                  </span>
                </div>
                <p className="ph-desc text-sw-forest">{row.reason}</p>
                <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base"
                  placeholder={t('coldChain.rationalePlaceholder')}
                  value={rationale[row.id] || ''}
                  onChange={(e) => setRationale((r) => ({ ...r, [row.id]: e.target.value }))}
                  
                />
                <div className="flex gap-2">
                  <Button onClick={() => decide(row, 'RELEASE')} disabled={busy} arrowChip className="rounded-full flex-1 justify-between font-bold">
                    {t('coldChain.release')}
                  </Button>
                  <Button onClick={() => decide(row, 'DISCARD')} disabled={busy} variant="outline" className="rounded-full flex-1 font-bold text-destructive hover:bg-destructive/10">
                    {t('coldChain.discard')}
                  </Button>
                </div>
                <p className="text-sm text-sw-muted">{t('coldChain.releaseNoBadge')}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
      {confirmDialog}
    </div>
  )
}
