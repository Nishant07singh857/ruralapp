'use client'

// Delivery partner panel (90-day, partition C): availability toggle
// with live location, real earnings from the payout ledger, and COD
// cash position + deposit declaration. When the ledger/profile tables
// are not migrated yet the API returns 503 SCHEMA_PENDING and this
// panel says so honestly — no mock numbers.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Currency } from '@/components/app/common/states'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { Wallet, MapPin, Power, Banknote, Star, TriangleAlert, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { formatINR } from '@/lib/money'
import { EmptyArt, LedgerRow, cardClass, rise, safeNum, useInFlightGuard } from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { fmtTime } from '@/components/app/common/format-date'
import { parsePositiveRupees } from '@/components/app/common/validate'

interface AvailabilityView {
  profile: {
    available: boolean
    latitude: number | null
    longitude: number | null
    locationUpdatedAt: string | null
    rating: number
    ratingCount: number
  } | null
  activeDeliveries: number
  codOutstandingPaise: number | null
}

interface EarningsView {
  summary: {
    todayPaise: number
    last7DaysPaise: number
    thisMonthPaise: number
    pendingPaise: number
    paidPaise: number
    deliveries: number
  }
  cod: { outstandingPaise: number; mismatchCount: number; openCount: number }
}

export function PartnerPanel() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [availability, setAvailability] = React.useState<AvailabilityView | null>(null)
  const [earnings, setEarnings] = React.useState<EarningsView | null>(null)
  const [unavailable, setUnavailable] = React.useState(false)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const guard = useInFlightGuard()
  const [depositRupees, setDepositRupees] = React.useState('')

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    try {
    // Ek API fail ho to dusri ka data phir bhi dikhe; dono fail hon to
    // error + retry — hamesha-skeleton kabhi nahi (audit #48).
    const [a, e] = await Promise.allSettled([
      api.get<AvailabilityView>('/delivery/partner/availability'),
      api.get<EarningsView>('/delivery/earnings'),
    ])
    if (a.status === 'fulfilled') setAvailability(a.value)
    if (e.status === 'fulfilled') setEarnings(e.value)
    const failed = [a, e].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
    if (failed) {
      if (failed.reason?.code === 'SCHEMA_PENDING') setUnavailable(true)
      else setLoadError(friendlyError(failed.reason))
    } else {
      setUnavailable(false)
      setLoadError(null)
    }
    } finally { guard.release('load') }
  }, [guard])

  React.useEffect(() => {
    load()
  }, [load])

  const toggleAvailability = async () => {
    if (!guard.acquire('availability')) return
    try {
    const goingAvailable = !availability?.profile?.available
    if (!goingAvailable && (availability?.activeDeliveries ?? 0) > 0 &&
      !await confirm(`${t('delivery.activeDeliveries')}: ${availability?.activeDeliveries} — ${t('delivery.goOffline')}?`)) return
    setBusy('availability')
    try {
      let coords: { latitude: number; longitude: number } | undefined
      if (goingAvailable) {
        coords = await new Promise((resolve, reject) => {
          if (!navigator.geolocation) return reject(new Error(t('pro3.del.locationUnavailable')))
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
            () => reject(new Error(t('pro3.del.allowLocation'))),
            { timeout: 10000 },
          )
        })
      }
      const updated = await api.post<AvailabilityView>('/delivery/partner/availability', {
        available: goingAvailable,
        ...coords,
      })
      setAvailability(updated)
      toast.success(goingAvailable ? t('pro3.del.nowAvailable') : t('pro3.del.nowOffline'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(null)
    }
    } finally { guard.release('availability') }
  }

  const declareDeposit = async () => {
    const rupees = parsePositiveRupees(depositRupees)
    const outstanding = earnings?.cod.outstandingPaise ?? 0
    if (rupees == null || Math.round(rupees * 100) > outstanding) {
      toast.error(t('pro3.del.enterDeposit'))
      return
    }
    if (!guard.acquire('deposit')) return
    try {
    if (!await confirm(`${formatINR(Math.round(rupees * 100))} — ${t('delivery.declareDeposit')}?`)) return
    setBusy('deposit')
    try {
      const res = await api.post<{ codOutstandingPaise: number }>('/delivery/cod/deposit', {
        amountPaise: Math.round(rupees * 100),
      })
      toast.success(t('pro3.del.depositDeclared'))
      setDepositRupees('')
      await load()
      void res
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(null)
    }
    } finally { guard.release('deposit') }
  }

  if (unavailable && !availability && !earnings) {
    return (
      <div role="status">
        <EmptyArt
          kind="earnings"
          title={t('pro3.del.partnerEyebrow')}
          sub={t('pro3.del.panelSettingUp')}
          action={
            <ArrowButton onClick={load}>
              <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
            </ArrowButton>
          }
        />
      </div>
    )
  }
  if (loadError && !availability && !earnings) {
    return (
      <div role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 p-5">
        <p className="text-base font-bold text-destructive">{loadError}</p>
        <button type="button" onClick={() => void load()} className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-full border border-destructive/50 px-5 font-bold text-destructive">
          <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
        </button>
      </div>
    )
  }
  if (!availability && !earnings) {
    // Two-card skeleton shaped like the panel itself — not a second
    // queue hero stacked under the real one.
    return (
      <div role="status" aria-busy="true" aria-label={t('common.loading')} className="grid gap-4 lg:grid-cols-2">
        <span className="sr-only">{t('common.loading')}</span>
        {[0, 1].map((i) => (
          <div key={i} aria-hidden className="rounded-card border border-sw-hairline bg-sw-card p-5 sm:p-6">
            <div className="h-4 w-32 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            <div className="mt-3 h-9 w-1/2 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            <div className="mt-5 space-y-3">
              <div className="h-4 w-full rounded-full bg-sw-sage motion-safe:animate-pulse" />
              <div className="h-4 w-2/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            </div>
            <div className="mt-6 h-14 w-full rounded-full bg-sw-sage motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    )
  }

  const available = !!availability?.profile?.available
  const codOutstanding = safeNum(earnings?.cod?.outstandingPaise)
  const summary = {
    todayPaise: safeNum(earnings?.summary?.todayPaise),
    last7DaysPaise: safeNum(earnings?.summary?.last7DaysPaise),
    thisMonthPaise: safeNum(earnings?.summary?.thisMonthPaise),
    pendingPaise: safeNum(earnings?.summary?.pendingPaise),
    paidPaise: safeNum(earnings?.summary?.paidPaise),
    deliveries: safeNum(earnings?.summary?.deliveries),
  }

  return (
    <div id="delivery-earnings" className="grid scroll-mt-24 gap-4 lg:grid-cols-2">
      {confirmDialog}
      {(loadError || unavailable) ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 lg:col-span-2">
          <p className="text-base font-semibold text-destructive">{loadError || t('pro3.del.panelSettingUp')}</p>
          <button type="button" onClick={() => void load()} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">{t('common.retry')}</button>
        </div>
      ) : null}
      {/* Availability — second on phone (earnings focal first),
          left column again on laptop */}
      <section className={`${cardClass} order-2 flex flex-col lg:order-1`} aria-label={t('pro3.del.availability')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Eyebrow>{t('pro3.del.partnerEyebrow')}</Eyebrow>
            <h2 className="mt-1.5 flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-forest">
              <Power className="h-6 w-6 text-sw-forest" aria-hidden />
              {t('pro3.del.availability')}
            </h2>
          </div>
          <Sticker tone={available ? 'lime' : 'sage'}>
            {available ? t('delivery.available') : t('delivery.offline')}
          </Sticker>
        </div>

        <div className="mt-4">
          <LedgerRow label={t('delivery.activeDeliveries')}>
            <span className="text-2xl tabular-nums">{safeNum(availability?.activeDeliveries)}</span>
          </LedgerRow>
          {availability?.profile && safeNum(availability.profile.ratingCount) > 0 && (
            <LedgerRow label={t('pro3.del.rating')}>
              <span className="inline-flex items-center gap-1.5">
                <Star className="h-5 w-5 fill-warning text-warning" aria-hidden />
                {safeNum(availability.profile.rating).toFixed(1)} ({safeNum(availability.profile.ratingCount)})
              </span>
            </LedgerRow>
          )}
          {availability?.profile?.locationUpdatedAt && (
            <LedgerRow
              label={
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-5 w-5 shrink-0" aria-hidden />
                  {t('pro3.del.locationShared')}
                </span>
              }
            >
              {fmtTime(availability.profile.locationUpdatedAt)}
            </LedgerRow>
          )}
        </div>

        <div className="mt-auto pt-5">
          {available ? (
            <button
              type="button"
              onClick={toggleAvailability}
              disabled={busy !== null}
              aria-busy={busy === 'availability' || undefined}
              className="inline-flex min-h-14 w-full items-center justify-center rounded-full border border-sw-hairline px-6 text-lg font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            >
              {busy === 'availability' ? t('pro3.del.pleaseWait') : t('delivery.goOffline')}
            </button>
          ) : (
            <ArrowButton
              variant="lime"
              onClick={toggleAvailability}
              disabled={busy !== null}
              aria-busy={busy === 'availability' || undefined}
              className="min-h-14 w-full justify-between ps-6 text-lg"
            >
              {busy === 'availability' ? t('pro3.del.pleaseWait') : t('pro3.del.goAvailableLocation')}
            </ArrowButton>
          )}
        </div>
      </section>

      {/* Earnings ledger */}
      <section
        className="order-1 rounded-card bg-sw-forest p-5 text-sw-cream sm:p-6 lg:order-2"
        aria-label={t('pro3.del.earnings')}
      >
        <Eyebrow tone="lime">{t('pro3.del.earningsEyebrow')}</Eyebrow>
        {/* Flat: aaj ka ank seedha forest par, card ke andar card nahi.
            Ank ka size StatHero wala hi rakha hai. */}
        <div {...rise(0)} className="mt-3">
          <p className="flex items-center gap-2 text-sm font-semibold leading-snug text-sw-cream/75">
            <Wallet className="h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
            {t('delivery.earningsToday')}
          </p>
          <p className="sw-tabular mt-3 text-[clamp(1.75rem,6vw,2.375rem)] font-semibold leading-[1.05] tracking-[-0.02em] [overflow-wrap:anywhere]">
            {formatINR(summary.todayPaise)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            {summary.pendingPaise > 0 ? (
              <span className="sw-tabular inline-flex items-center gap-1 rounded-full bg-sw-lime px-2.5 py-1 text-sm font-bold leading-tight text-sw-forest">
                {formatINR(summary.pendingPaise)} {t('delivery.pendingPayout')}
              </span>
            ) : null}
            <span className="text-sm leading-snug text-sw-cream/80">
              {t('pro3.del.deliveriesCount', { count: summary.deliveries })}
            </span>
          </div>
        </div>
        {/* Period bars — cumulative windows, each labelled with its real total */}
        <div className="mt-5 space-y-3" role="img" aria-label={t('pro3.del.earnings')}>
          {[
            { label: t('delivery.earningsToday'), value: summary.todayPaise },
            { label: `${t('pro3.del.last7Days')} ÷ 7`, value: Math.round(summary.last7DaysPaise / 7) },
            { label: `${t('delivery.earningsMonth')} ÷ 30`, value: Math.round(summary.thisMonthPaise / 30) },
          ].map((row) => {
            const max = Math.max(summary.todayPaise, summary.last7DaysPaise / 7, summary.thisMonthPaise / 30, 1)
            return (
              <div key={row.label}>
                <div className="flex items-baseline justify-between gap-3 text-base">
                  <span className="min-w-0 break-words text-sw-cream/75">{row.label}</span>
                  <span className="shrink-0 font-bold tabular-nums"><Currency amount={row.value} /></span>
                </div>
                <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-sw-cream/15">
                  <div
                    className="h-full rounded-full bg-sw-lime transition-[width] duration-300 ease-out motion-reduce:transition-none"
                    style={{ width: `${Math.max(row.value > 0 ? 4 : 0, (row.value / max) * 100)}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="min-w-0 break-words text-base text-sw-cream/75">{t('delivery.pendingPayout')}</span>
            <span className="shrink-0 text-lg font-bold tabular-nums"><Currency amount={summary.pendingPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="min-w-0 break-words text-base text-sw-cream/75">{t('pro3.del.paidOut')}</span>
            <span className="shrink-0 text-lg font-bold tabular-nums"><Currency amount={summary.paidPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="inline-flex min-w-0 items-center gap-2 break-words text-base text-sw-cream/75">
              <Banknote className="h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
              {t('delivery.codWithYou')}
            </span>
            <span className={`shrink-0 text-2xl font-bold tabular-nums ${codOutstanding > 0 ? 'text-sw-lime' : ''}`}>
              <Currency amount={codOutstanding} />
            </span>
          </div>
        </div>

        {safeNum(earnings?.cod?.mismatchCount) > 0 && (
          <p className="mt-2 flex items-start gap-2 rounded-card bg-sw-cream/10 px-4 py-3 text-base leading-relaxed text-sw-cream" role="status">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
            {t('pro3.del.codMismatchNote', { count: safeNum(earnings?.cod?.mismatchCount) })}
          </p>
        )}

        {codOutstanding > 0 && (
          <div className="mt-4">
            <Label htmlFor="cod-deposit" className="text-base font-bold text-sw-cream">{t('pro3.del.depositedAria')}</Label>
            <form className="mt-2 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void declareDeposit() }}>
            <Input
              id="cod-deposit"
              inputMode="decimal"
              enterKeyHint="done"
              placeholder={t('pro3.del.depositedPlaceholder')}
              value={depositRupees}
              onChange={(e) => setDepositRupees(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
              className="min-h-14 flex-1 rounded-full border-sw-cream/25 bg-sw-cream/10 px-5 text-lg text-sw-cream placeholder:text-sw-cream/75"
              aria-label={t('pro3.del.depositedAria')}
            />
            <button
              type="submit"
              disabled={busy !== null}
              aria-busy={busy === 'deposit' || undefined}
              className="inline-flex min-h-14 shrink-0 items-center justify-center rounded-full bg-sw-lime px-6 text-lg font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-mint disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-lime/60"
            >
              {busy === 'deposit' ? t('pro3.del.pleaseWait') : t('delivery.declareDeposit')}
            </button>
            </form>
          </div>
        )}
      </section>
    </div>
  )
}
