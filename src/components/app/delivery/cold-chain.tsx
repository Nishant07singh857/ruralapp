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
import { Timeline, rise, safeNum, useInFlightGuard } from './ui'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { friendlyError } from '@/lib/friendly-error'
import { parseTemperatureC, fileProblem } from '@/components/app/common/validate'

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
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const guard = useInFlightGuard()
  const { confirm, confirmDialog } = useConfirm()
  const [retrying, setRetrying] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setRetrying(true)
    try {
      const d = await api.get<ChainState>(`/cold-chain/orders/${encodeURIComponent(orderId)}`)
      setChain(d ? { ...d, missingCheckpoints: Array.isArray(d.missingCheckpoints) ? d.missingCheckpoints.map(String) : [], range: d.range && Number.isFinite(Number(d.range.minC)) && Number.isFinite(Number(d.range.maxC)) ? { minC: safeNum(d.range.minC), maxC: safeNum(d.range.maxC) } : null } : null)
      setLoadFailed(false)
    } catch {
      // Load fail != "cold-chain nahi hai": rider ko dikhao, chup mat raho.
      setLoadFailed(true)
    } finally {
      guard.release('load')
      setRetrying(false)
    }
  }, [orderId, guard])

  React.useEffect(() => { load() }, [load])

  if (loadFailed && !chain) {
    return (
      <section className="rounded-card border border-destructive/40 bg-destructive/10 p-5" role="alert">
        <p className="text-base font-bold text-destructive">{t('common.error')}</p>
        <button type="button" onClick={() => void load()} disabled={retrying} aria-busy={retrying || undefined} className="mt-2 min-h-12 rounded-full border border-destructive/50 px-5 font-bold text-destructive">
          {t('common.retry')}
        </button>
      </section>
    )
  }
  // Not a cold-chain order: render nothing rather than implying a claim.
  if (!chain?.required) return null

  const submit = async () => {
    // Khaali temp = 0°C submit ho jata tha — blank ab invalid hai, seema bhi hai.
    const temp = parseTemperatureC(tempC)
    if (temp == null) { setFieldError(t('coldChain.tempInvalid')); document.getElementById('cc-handover-temp')?.focus(); return }
    if (!photo) { setFieldError(t('coldChain.photoRequired')); document.getElementById('cc-handover-photo')?.focus(); return }
    if (fileProblem(photo, { kinds: ['image'] })) { setFieldError(t('pro3.del.uploadFailed')); return }
    if (!guard.acquire('submit')) return
    try {
    const outOfRange = chain.range && (temp < chain.range.minC || temp > chain.range.maxC)
    if (!(await confirm(`${temp.toFixed(1)}°C — ${t('coldChain.logHandover')}?`, { destructive: Boolean(outOfRange) }))) return
    setFieldError(null)
    setBusy(true)
    try {
      const form = new FormData()
      form.append('checkpoint', 'HANDOVER')
      form.append('tempC', String(temp))
      form.append('source', 'MANUAL')
      form.append('file', photo)
      const res = await fetch(`/api/v1/cold-chain/orders/${encodeURIComponent(orderId)}/evidence`, {
        method: 'POST', body: form, credentials: 'same-origin',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json?.error?.message || t('pro3.del.uploadFailed'))
      if (json.data?.excursion) toast.error(t('coldChain.excursionQuarantined'))
      else toast.success(t('coldChain.handoverLogged'))
      setTempC('')
      setPhoto(null)
      if (fileRef.current) fileRef.current.value = ''
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      setBusy(false)
    }
    } finally { guard.release('submit') }
  }

  const quarantined = chain.quarantineStatus === 'QUARANTINED'

  return (
    <section
      className="rounded-card border border-sw-hairline bg-sw-mint p-5 sm:p-6"
      aria-label={t('coldChain.handoverTitle')}
    >
      {confirmDialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('pro3.del.coldChainEyebrow')}</Eyebrow>
          <h2 className="mt-1.5 flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-forest">
            <Thermometer className="h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
            {t('coldChain.handoverTitle')}
          </h2>
        </div>
        {chain.range && (
          <span className="inline-flex items-center rounded-full bg-sw-card px-4 py-2 text-lg font-bold tabular-nums text-sw-forest">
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
      <div className="mt-4 rounded-card bg-sw-card p-4 sm:p-5">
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
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-3.5 py-1.5 text-sm font-bold text-destructive-foreground">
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
                  className="inline-flex rounded-full border border-sw-hairline px-3.5 py-1.5 text-sm font-bold text-sw-forest"
                >
                  {cp === 'DISPATCH' ? t('coldChain.dispatchEvidence') : cp === 'HANDOVER' ? t('coldChain.handoverTitle') : cp}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 border-t border-sw-hairline pt-4">
          <Timeline
            steps={['DISPATCH', 'HANDOVER'].map((cp) => ({
              label: cp === 'DISPATCH' ? t('coldChain.dispatchEvidence') : t('coldChain.handoverTitle'),
              state: chain.missingCheckpoints.includes(cp)
                ? (cp === 'HANDOVER' ? 'current' as const : 'upcoming' as const)
                : 'done' as const,
            }))}
          />
        </div>
        <p className="mt-3 text-base leading-relaxed text-sw-muted">
          {quarantined ? t('pro3.del.quarantineCalm') : t('pro3.del.coldChainCalm')}
        </p>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void submit() }} noValidate>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cc-handover-temp" className="text-base font-bold text-sw-forest">
            {t('coldChain.temperatureC')}
          </Label>
          <Input
            id="cc-handover-temp"
            inputMode="decimal"
            value={tempC}
            onChange={(e) => setTempC(e.target.value)}
            placeholder="5.0"
            className="mt-2 min-h-14 rounded-2xl border-input bg-sw-card px-5 text-2xl font-bold tabular-nums text-sw-forest"
          />
        </div>
        <div>
          <Label htmlFor="cc-handover-photo" className="text-base font-bold text-sw-forest">
            <Camera className="me-1.5 inline h-5 w-5" aria-hidden />
            {t('coldChain.photoRequiredLabel')}
          </Label>
          <Input
            id="cc-handover-photo"
            type="file"
            ref={fileRef}
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
            capture="environment"
            className="mt-2 min-h-14 rounded-2xl border-input bg-sw-card px-5 py-2 text-base text-sw-ink file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-bold file:text-sw-cream"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
          {photo && (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-sw-forest">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{photo.name}</span>
            </p>
          )}
        </div>
      </div>

      {chain.range && tempC.trim() && Number.isFinite(Number(tempC)) && (() => {
        const temp = Number(tempC)
        const { minC, maxC } = chain.range
        const span = Math.max(1, maxC - minC)
        const pct = Math.min(100, Math.max(0, ((temp - (minC - span / 2)) / (span * 2)) * 100))
        const inRange = temp >= minC && temp <= maxC
        return (
          <div {...rise(0)} className="motion-safe:animate-slide-up-fade mt-4 rounded-card bg-sw-card p-4">
            <div className="flex items-baseline justify-between gap-3 text-base">
              <span className="font-bold tabular-nums text-sw-forest">{temp.toFixed(1)}°C</span>
              <span className={`font-bold ${inRange ? 'text-sw-olive' : 'text-destructive'}`}>
                {inRange ? t('delv6.coldChain.inRange') : t('delv6.coldChain.outOfRange')}
              </span>
              <span className="tabular-nums text-sw-muted">{minC}°–{maxC}°C</span>
            </div>
            <div aria-hidden className="relative mt-2 h-2.5 rounded-full bg-sw-sage">
              <span className="absolute inset-y-0 rounded-full bg-sw-lime" style={{ left: '25%', right: '25%' }} />
              <span
                className={`absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-sw-card transition-[left] duration-300 ease-out motion-reduce:transition-none ${inRange ? 'bg-sw-forest' : 'bg-destructive'}`}
                style={{ left: `${pct}%` }}
              />
            </div>
          </div>
        )
      })()}

      {fieldError ? <p role="alert" className="mt-3 text-base font-bold text-destructive">{fieldError}</p> : null}
      <ArrowButton
        type="submit"
        disabled={busy || (chain.complete && !chain.missingCheckpoints.includes('HANDOVER'))}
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
      </form>
    </section>
  )
}
