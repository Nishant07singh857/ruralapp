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
import { EmptyArt, LedgerRow, StatHero, cardClass, rise } from './ui'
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
  const [busy, setBusy] = React.useState(false)
  const [depositRupees, setDepositRupees] = React.useState('')

  const load = React.useCallback(async () => {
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
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const toggleAvailability = async () => {
    const goingAvailable = !availability?.profile?.available
    if (!goingAvailable && (availability?.activeDeliveries ?? 0) > 0 &&
      !await confirm(`${t('delivery.activeDeliveries')}: ${availability?.activeDeliveries} — ${t('delivery.goOffline')}?`)) return
    setBusy(true)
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
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const declareDeposit = async () => {
    const rupees = parsePositiveRupees(depositRupees)
    const outstanding = earnings?.cod.outstandingPaise ?? 0
    if (rupees == null || Math.round(rupees * 100) > outstanding) {
      toast.error(t('pro3.del.enterDeposit'))
      return
    }
    if (!await confirm(`${formatINR(Math.round(rupees * 100))} — ${t('delivery.declareDeposit')}?`)) return
    setBusy(true)
    try {
      const res = await api.post<{ codOutstandingPaise: number }>('/delivery/cod/deposit', {
        amountPaise: Math.round(rupees * 100),
      })
      toast.success(t('pro3.del.depositDeclared'))
      setDepositRupees('')
      await load()
      void res
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  if (unavailable) {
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
  if (loadError && (!availability || !earnings)) {
    return (
      <div role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 p-5">
        <p className="text-base font-bold text-destructive">{loadError}</p>
        <button type="button" onClick={() => void load()} className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-full border border-destructive/50 px-5 font-bold text-destructive">
          <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
        </button>
      </div>
    )
  }
  if (!availability || !earnings) {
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

  const available = !!availability.profile?.available
  const codOutstanding = earnings.cod.outstandingPaise

  return (
    <div id="delivery-earnings" className="grid scroll-mt-24 gap-4 lg:grid-cols-2">
      {confirmDialog}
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
            <span className="text-2xl tabular-nums">{availability.activeDeliveries}</span>
          </LedgerRow>
          {availability.profile && availability.profile.ratingCount > 0 && (
            <LedgerRow label={t('pro3.del.rating')}>
              <span className="inline-flex items-center gap-1.5">
                <Star className="h-5 w-5 fill-warning text-warning" aria-hidden />
                {availability.profile.rating.toFixed(1)} ({availability.profile.ratingCount})
              </span>
            </LedgerRow>
          )}
          {availability.profile?.locationUpdatedAt && (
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
              disabled={busy}
              aria-busy={busy}
              className="inline-flex min-h-14 w-full items-center justify-center rounded-full border border-sw-hairline px-6 text-lg font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            >
              {busy ? t('pro3.del.pleaseWait') : t('delivery.goOffline')}
            </button>
          ) : (
            <ArrowButton
              variant="lime"
              onClick={toggleAvailability}
              disabled={busy}
              aria-busy={busy}
              className="min-h-14 w-full justify-between ps-6 text-lg"
            >
              {busy ? t('pro3.del.pleaseWait') : t('pro3.del.goAvailableLocation')}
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
        <div {...rise(0)} className="mt-3">
          <StatHero
            tone="mint"
            icon={<Wallet className="h-5 w-5" aria-hidden />}
            label={t('delivery.earningsToday')}
            value={formatINR(earnings.summary.todayPaise)}
            sub={t('pro3.del.deliveriesCount', { count: earnings.summary.deliveries })}
            delta={earnings.summary.pendingPaise > 0 ? formatINR(earnings.summary.pendingPaise) : undefined}
            deltaLabel={earnings.summary.pendingPaise > 0 ? t('delivery.pendingPayout') : undefined}
          />
        </div>
        {/* Period bars — cumulative windows, each labelled with its real total */}
        <div className="mt-5 space-y-3" role="img" aria-label={t('pro3.del.earnings')}>
          {[
            { label: t('delivery.earningsToday'), value: earnings.summary.todayPaise },
            { label: `${t('pro3.del.last7Days')} ÷ 7`, value: Math.round(earnings.summary.last7DaysPaise / 7) },
            { label: `${t('delivery.earningsMonth')} ÷ 30`, value: Math.round(earnings.summary.thisMonthPaise / 30) },
          ].map((row) => {
            const max = Math.max(earnings.summary.todayPaise, earnings.summary.last7DaysPaise / 7, earnings.summary.thisMonthPaise / 30, 1)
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
            <span className="shrink-0 text-lg font-bold tabular-nums"><Currency amount={earnings.summary.pendingPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="min-w-0 break-words text-base text-sw-cream/75">{t('pro3.del.paidOut')}</span>
            <span className="shrink-0 text-lg font-bold tabular-nums"><Currency amount={earnings.summary.paidPaise} /></span>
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

        {earnings.cod.mismatchCount > 0 && (
          <p className="mt-2 flex items-start gap-2 rounded-card bg-sw-cream/10 px-4 py-3 text-base leading-relaxed text-sw-cream" role="status">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
            {t('pro3.del.codMismatchNote', { count: earnings.cod.mismatchCount })}
          </p>
        )}

        {codOutstanding > 0 && (
          <div className="mt-4">
            <Label htmlFor="cod-deposit" className="text-base font-bold text-sw-cream">{t('pro3.del.depositedAria')}</Label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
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
              type="button"
              onClick={declareDeposit}
              disabled={busy}
              aria-busy={busy}
              className="inline-flex min-h-14 shrink-0 items-center justify-center rounded-full bg-sw-lime px-6 text-lg font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-mint disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-lime/60"
            >
              {busy ? t('pro3.del.pleaseWait') : t('delivery.declareDeposit')}
            </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
