'use client'

// Delivery cold-chain handover (180-day Partition B): the assigned
// partner records HANDOVER temperature + photo at the patient's door.
// Shows the server-computed evidence-chain state; an excursion reading
// is recorded honestly and quarantines the parcel server-side.

import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Thermometer, Camera, Loader2, ShieldCheck, TriangleAlert, CheckCircle2 } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'

interface ChainState {
  required: boolean
  badge: boolean
  complete: boolean
  missingCheckpoints: string[]
  quarantineStatus: string | null
  range: { minC: number; maxC: number } | null
}

export function DeliveryColdChain({ orderId }: { orderId: string }) {
  const t = useT()
  const [chain, setChain] = React.useState<ChainState | null>(null)
  const [tempC, setTempC] = React.useState('')
  const [photo, setPhoto] = React.useState<File | null>(null)
  const [busy, setBusy] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      setChain(await api.get<ChainState>(`/cold-chain/orders/${orderId}`))
    } catch {
      setChain(null)
    }
  }, [orderId])

  React.useEffect(() => { load() }, [load])

  // Not a cold-chain order (or state unavailable): render nothing rather
  // than implying a cold-chain claim.
  if (!chain?.required) return null

  const submit = async () => {
    const temp = Number(tempC)
    if (!Number.isFinite(temp)) return toast.error(t('coldChain.tempInvalid'))
    if (!photo) return toast.error(t('coldChain.photoRequired'))
    setBusy(true)
    try {
      const form = new FormData()
      form.append('checkpoint', 'HANDOVER')
      form.append('tempC', String(temp))
      form.append('source', 'MANUAL')
      form.append('file', photo)
      const res = await fetch(`/api/v1/cold-chain/orders/${orderId}/evidence`, {
        method: 'POST', body: form, credentials: 'same-origin',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json?.error?.message || t('pro3.del.uploadFailed'))
      if (json.data?.excursion) toast.error(t('coldChain.excursionQuarantined'))
      else toast.success(t('coldChain.handoverLogged'))
      setTempC('')
      setPhoto(null)
      load()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const quarantined = chain.quarantineStatus === 'QUARANTINED'

  return (
    <section
      className="rounded-[1.75rem] border border-sw-hairline bg-sw-mint p-5 sm:p-6"
      aria-label={t('coldChain.handoverTitle')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('pro3.del.coldChainEyebrow')}</Eyebrow>
          <h2 className="mt-1.5 flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest">
            <Thermometer className="h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
            {t('coldChain.handoverTitle')}
          </h2>
        </div>
        {chain.range && (
          <span className="inline-flex items-center rounded-full bg-sw-card px-4 py-2 text-lg font-semibold tabular-nums text-sw-forest">
            {chain.range.minC}°–{chain.range.maxC}°C
          </span>
        )}
      </div>

      {chain.range && (
        <p className="mt-2 text-base text-sw-muted">
          {t('coldChain.rangeHint', { min: chain.range.minC, max: chain.range.maxC })}
        </p>
      )}

      {/* Evidence gate, stated calmly: what is proven, what is missing */}
      <div className="mt-4 rounded-[1.25rem] bg-sw-card p-4 sm:p-5">
        <div className="flex flex-wrap gap-2">
          {chain.badge ? (
            <Sticker tone="lime">
              <ShieldCheck className="h-4 w-4" aria-hidden />
              {t('coldChain.badgeVerified')}
            </Sticker>
          ) : (
            <Sticker tone="sage">
              <TriangleAlert className="h-4 w-4" aria-hidden />
              {t('coldChain.evidenceIncomplete')}
            </Sticker>
          )}
          {quarantined && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-3.5 py-1.5 text-sm font-semibold text-destructive-foreground">
              <TriangleAlert className="h-4 w-4" aria-hidden />
              {t('coldChain.quarantined')}
            </span>
          )}
          {chain.complete && !quarantined && (
            <Sticker tone="forest">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              {t('pro3.del.evidenceComplete')}
            </Sticker>
          )}
        </div>

        {chain.missingCheckpoints.length > 0 && (
          <div className="mt-3 border-t border-sw-hairline pt-3">
            <p className="text-base text-sw-muted">
              {t('coldChain.missingCheckpoints', { list: chain.missingCheckpoints.join(', ') })}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {chain.missingCheckpoints.map((cp) => (
                <span
                  key={cp}
                  className="inline-flex rounded-full border border-sw-hairline px-3.5 py-1.5 text-sm font-semibold text-sw-forest"
                >
                  {cp}
                </span>
              ))}
            </div>
          </div>
        )}

        <p className="mt-3 text-base leading-relaxed text-sw-muted">
          {quarantined ? t('pro3.del.quarantineCalm') : t('pro3.del.coldChainCalm')}
        </p>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cc-handover-temp" className="text-base font-semibold text-sw-forest">
            {t('coldChain.temperatureC')}
          </Label>
          <Input
            id="cc-handover-temp"
            inputMode="decimal"
            value={tempC}
            onChange={(e) => setTempC(e.target.value)}
            placeholder="5.0"
            className="mt-2 min-h-14 rounded-full border-sw-hairline bg-sw-card px-5 text-2xl font-semibold tabular-nums text-sw-forest"
          />
        </div>
        <div>
          <Label htmlFor="cc-handover-photo" className="text-base font-semibold text-sw-forest">
            <Camera className="me-1.5 inline h-5 w-5" aria-hidden />
            {t('coldChain.photoRequiredLabel')}
          </Label>
          <Input
            id="cc-handover-photo"
            type="file"
            accept="image/*"
            capture="environment"
            className="mt-2 min-h-14 rounded-full border-sw-hairline bg-sw-card px-5 py-2 text-base text-sw-ink file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-semibold file:text-sw-cream"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
          {photo && (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-sw-forest">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{photo.name}</span>
            </p>
          )}
        </div>
      </div>

      <ArrowButton
        onClick={submit}
        disabled={busy}
        className="mt-5 min-h-14 w-full justify-between ps-6 text-lg"
      >
        <span className="inline-flex items-center gap-2">
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : (
            <Thermometer className="h-5 w-5" aria-hidden />
          )}
          {t('coldChain.logHandover')}
        </span>
      </ArrowButton>
    </section>
  )
}
