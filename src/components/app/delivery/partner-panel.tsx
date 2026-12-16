'use client'

// Delivery partner panel (90-day, partition C): availability toggle
// with live location, real earnings from the payout ledger, and COD
// cash position + deposit declaration. When the ledger/profile tables
// are not migrated yet the API returns 503 SCHEMA_PENDING and this
// panel says so honestly — no mock numbers.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Input } from '@/components/ui/input'
import { Currency } from '@/components/app/common/states'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { LoadingState as DesignLoadingState } from '@/components/design/states'
import { Wallet, MapPin, Power, Banknote, Star, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { LedgerRow, cardClass } from './ui'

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
  const [availability, setAvailability] = React.useState<AvailabilityView | null>(null)
  const [earnings, setEarnings] = React.useState<EarningsView | null>(null)
  const [unavailable, setUnavailable] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [depositRupees, setDepositRupees] = React.useState('')

  const load = React.useCallback(async () => {
    try {
      const [a, e] = await Promise.all([
        api.get<AvailabilityView>('/delivery/partner/availability'),
        api.get<EarningsView>('/delivery/earnings'),
      ])
      setAvailability(a)
      setEarnings(e)
      setUnavailable(false)
    } catch (err: any) {
      if (err.code === 'SCHEMA_PENDING') setUnavailable(true)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const toggleAvailability = async () => {
    const goingAvailable = !availability?.profile?.available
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
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  const declareDeposit = async () => {
    const rupees = Number(depositRupees)
    if (!Number.isFinite(rupees) || rupees <= 0) {
      toast.error(t('pro3.del.enterDeposit'))
      return
    }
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
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (unavailable) {
    return (
      <section className="rounded-[1.75rem] bg-sw-sage p-5 sm:p-6" role="status">
        <Eyebrow className="text-sw-forest">{t('pro3.del.partnerEyebrow')}</Eyebrow>
        <p className="mt-2 text-lg leading-relaxed text-sw-forest">
          {t('pro3.del.panelSettingUp')}
        </p>
      </section>
    )
  }
  if (!availability || !earnings) return <DesignLoadingState label={t('common.loading')} rows={1} />

  const available = !!availability.profile?.available
  const codOutstanding = earnings.cod.outstandingPaise

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Availability */}
      <section className={cardClass} aria-label={t('pro3.del.availability')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Eyebrow>{t('pro3.del.partnerEyebrow')}</Eyebrow>
            <h2 className="mt-1.5 flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest">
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
              {new Date(availability.profile.locationUpdatedAt).toLocaleTimeString()}
            </LedgerRow>
          )}
        </div>

        {available ? (
          <button
            type="button"
            onClick={toggleAvailability}
            disabled={busy}
            className="mt-5 inline-flex min-h-14 w-full items-center justify-center rounded-full border border-sw-hairline px-6 text-lg font-semibold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {busy ? t('pro3.del.pleaseWait') : t('delivery.goOffline')}
          </button>
        ) : (
          <ArrowButton
            variant="lime"
            onClick={toggleAvailability}
            disabled={busy}
            className="mt-5 min-h-14 w-full justify-between ps-6 text-lg"
          >
            {busy ? t('pro3.del.pleaseWait') : t('pro3.del.goAvailableLocation')}
          </ArrowButton>
        )}
      </section>

      {/* Earnings ledger */}
      <section
        className="rounded-[1.75rem] bg-sw-forest p-5 text-sw-cream sm:p-6"
        aria-label={t('pro3.del.earnings')}
      >
        <Eyebrow tone="lime">{t('pro3.del.earningsEyebrow')}</Eyebrow>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-base text-sw-cream/75">{t('delivery.earningsToday')}</p>
            <p className="mt-1 text-5xl font-medium leading-none tracking-tight tabular-nums">
              <Currency amount={earnings.summary.todayPaise} />
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-sw-cream/10 px-4 py-2 text-base font-semibold tabular-nums">
            <Wallet className="h-5 w-5 text-sw-lime" aria-hidden />
            {t('pro3.del.deliveriesCount', { count: earnings.summary.deliveries })}
          </span>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="text-base text-sw-cream/75">{t('pro3.del.last7Days')}</span>
            <span className="text-lg font-semibold tabular-nums"><Currency amount={earnings.summary.last7DaysPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="text-base text-sw-cream/75">{t('delivery.earningsMonth')}</span>
            <span className="text-lg font-semibold tabular-nums"><Currency amount={earnings.summary.thisMonthPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="text-base text-sw-cream/75">{t('delivery.pendingPayout')}</span>
            <span className="text-lg font-semibold tabular-nums"><Currency amount={earnings.summary.pendingPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 border-b border-sw-cream/15 py-3">
            <span className="text-base text-sw-cream/75">{t('pro3.del.paidOut')}</span>
            <span className="text-lg font-semibold tabular-nums"><Currency amount={earnings.summary.paidPaise} /></span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="inline-flex items-center gap-2 text-base text-sw-cream/75">
              <Banknote className="h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
              {t('delivery.codWithYou')}
            </span>
            <span className={`text-2xl font-semibold tabular-nums ${codOutstanding > 0 ? 'text-sw-lime' : ''}`}>
              <Currency amount={codOutstanding} />
            </span>
          </div>
        </div>

        {earnings.cod.mismatchCount > 0 && (
          <p className="mt-2 flex items-start gap-2.5 rounded-[1.25rem] bg-sw-cream/10 px-4 py-3 text-base leading-relaxed text-sw-cream" role="status">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
            {t('pro3.del.codMismatchNote', { count: earnings.cod.mismatchCount })}
          </p>
        )}

        {codOutstanding > 0 && (
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <Input
              inputMode="decimal"
              placeholder={t('pro3.del.depositedPlaceholder')}
              value={depositRupees}
              onChange={(e) => setDepositRupees(e.target.value.replace(/[^0-9.]/g, ''))}
              className="min-h-14 flex-1 rounded-full border-sw-cream/25 bg-sw-cream/10 px-5 text-lg text-sw-cream placeholder:text-sw-cream/75"
              aria-label={t('pro3.del.depositedAria')}
            />
            <button
              type="button"
              onClick={declareDeposit}
              disabled={busy}
              className="inline-flex min-h-14 shrink-0 items-center justify-center rounded-full bg-sw-lime px-6 text-lg font-semibold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-mint disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-lime/60"
            >
              {t('delivery.declareDeposit')}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
