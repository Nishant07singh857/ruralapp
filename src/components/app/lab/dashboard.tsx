'use client'

import dynamic from 'next/dynamic'

const LabQa = dynamic(() => import('./qa').then(m => m.LabQa), { ssr: false })

// Lab dashboard — queue-first. Real data from GET /api/v1/lab-orders
// (summary + recent). The centre of the screen is today's sample queue;
// the counts above it are tappable actions that open the orders queue
// pre-filtered to that status. Loading, error and empty states explicit.

import * as React from 'react'
import { ArrowRight, Award, Beaker, CalendarClock, FlaskConical, ShieldCheck, Wallet } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Currency } from '@/components/app/common/states'
import { ErrorState, LoadingState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { useAppStore } from '@/store/app-store'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { fetchLabOrders, type LabOrdersResponse } from './lab-api'
import {
  ActionCountTile, LicenceAlert, PipelineTrack, RefreshPill, relTimeLabel, riseClass, riseStyle,
  todayBookingsLabel,
  cardClass, pillOutlineClass, safeNum, useInFlightGuard,
} from './lab-ui'
import { StatHero } from '@/components/design/stat-hero'
import { ProgressRing } from '@/components/design/progress-ring'
import { RichRow } from '@/components/design/rich-row'
import { EmptyArt } from '@/components/design/empty-art'
import { SectionCard } from '@/components/design/section-card'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime } from '@/components/app/common/format-date'

const ACTIVE_STATUSES = ['BOOKED', 'SAMPLE_COLLECTED', 'PROCESSING', 'REPORT_READY']

export function LabDashboard() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [data, setData] = React.useState<LabOrdersResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const guard = useInFlightGuard()

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setLoading(true)
    setError(null)
    try {
      const d = await fetchLabOrders()
      setData({ ...d, items: (d?.items || []).filter(Boolean), total: safeNum(d?.total), summary: { byStatus: d?.summary?.byStatus || {}, todayBookings: safeNum(d?.summary?.todayBookings), todayBookingsValuePaise: safeNum(d?.summary?.todayBookingsValuePaise) } })
    } catch (e) {
      setError(friendlyError(e, t('pro3.lab.loadOrdersError')))
    } finally {
      guard.release('load')
      setLoading(false)
    }
    // t is stable enough for the fallback string; load identity is kept
    // so the mount effect below does not refetch on language change.
  }, [guard])

  React.useEffect(() => { load() }, [load])

  if (loading && !data) return <LoadingState label={t('common.loading')} showLabel />
  if (error && !data) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>
        }
      />
    )
  }
  if (!data) return null

  const { summary, lab } = data
  // Queue = samples still waiting on this lab, soonest scheduled first.
  const queue = data.items
    .filter((o) => ACTIVE_STATUSES.includes(o.status))
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))
    .slice(0, 10)

  const waiting = ACTIVE_STATUSES.reduce((n, st) => n + safeNum(summary.byStatus[st]), 0)
  const activeTotal = data.items.filter((o) => ACTIVE_STATUSES.includes(o.status)).length
  const delivered = safeNum(summary.byStatus.DELIVERED)
  const pipelineTotal = waiting + delivered
  const nextSample = queue.find((o) => +new Date(o.scheduledAt) >= Date.now()) || null
  const overdueSample = queue.find((o) => +new Date(o.scheduledAt) < Date.now()) || null
  const heroSample = overdueSample || nextSample
  const bookingsSpark = (() => {
    const out = new Array(7).fill(0) as number[]
    const start = new Date(); start.setHours(0, 0, 0, 0)
    for (const o of data.items) {
      const d = new Date(o.createdAt); d.setHours(0, 0, 0, 0)
      const idx = 6 - Math.round((+start - +d) / 86400000)
      if (idx >= 0 && idx < 7) out[idx] += 1
    }
    return out
  })()

  const actions = [
    {
      status: 'BOOKED',
      value: safeNum(summary.byStatus.BOOKED),
      label: t('lab.newRequests'),
      hint: t('pro3.lab.hintCollect'),
    },
    {
      status: 'SAMPLE_COLLECTED',
      value: safeNum(summary.byStatus.SAMPLE_COLLECTED),
      label: t('lab.status.SAMPLE_COLLECTED'),
      hint: t('pro3.lab.hintProcess'),
    },
    {
      status: 'PROCESSING',
      value: safeNum(summary.byStatus.PROCESSING),
      label: t('lab.status.PROCESSING'),
      hint: t('pro3.lab.hintUpload'),
    },
    {
      status: 'REPORT_READY',
      value: safeNum(summary.byStatus.REPORT_READY),
      label: t('lab.reportsReady'),
      hint: t('pro3.lab.hintDeliver'),
    },
  ]

  return (
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      {lab && !lab.licenceValid && (
        <LicenceAlert
          reason={lab.licenceBlockReason || t('lab.licenceBlocked')}
          detail={t('pro3.lab.licenceBlockedDetail')}
        />
      )}

      {/* Queue hero: waiting count first, next sample, one primary action */}
      <section className={`relative overflow-hidden rounded-sheet bg-sw-forest p-4 text-sw-cream sm:p-6 ${riseClass}`} style={riseStyle(0)}>
        <span aria-hidden="true" className="absolute -end-20 -top-28 size-72 rounded-full bg-sw-lime/20" />
        <span aria-hidden="true" className="absolute -bottom-32 end-32 size-64 rounded-full border border-sw-cream/15" />
        <div className="relative flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="min-w-0 flex-1 basis-72">
            <Eyebrow tone="lime">{t('pro3.lab.eyebrowQueue')}</Eyebrow>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="min-w-0 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-sw-cream sm:text-[2rem]">
                {lab?.name || t('lab.dashboard')}
              </h1>
              {lab?.nabl?.verified && (
                <Sticker tone="lime">
                  <Award className="h-4 w-4" aria-hidden="true" />
                  NABL {lab.nabl.number}
                </Sticker>
              )}
            </div>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-cream/85">
              {t('lab.queueSubtitle')}
            </p>
            {heroSample ? (
              <p className="mt-4 flex flex-wrap items-center gap-2 text-base">
                <span className={`rounded-full px-3 py-1 text-sm font-bold ${overdueSample ? 'bg-destructive text-destructive-foreground' : 'bg-sw-lime text-sw-forest'}`}>
                  {overdueSample ? t('fix3.overdueAppt') : t('v6.lab.nextSample')} · {relTimeLabel(heroSample.scheduledAt, t)}
                </span>
                <span className="font-bold">{heroSample.patient?.name || t('pro3.lab.patient')}</span>
                <span className="text-sw-cream/80">· {heroSample.test?.name || '—'} · {heroSample.orderCode}</span>
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <ArrowButton variant="lime" onClick={() => setView('lab-orders')}>
                {t('pro3.lab.openQueue')}
              </ArrowButton>
              <button
                type="button"
                onClick={() => setView('lab-tests')}
                className="inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-cream/40 px-5 text-base font-bold text-sw-cream hover:bg-sw-forest-deep"
              >
                <Beaker className="h-5 w-5" aria-hidden="true" />
                {t('pro3.lab.manageTests')}
              </button>
              <button type="button" onClick={() => document.getElementById('lab-qa-title')?.scrollIntoView({ behavior: 'smooth' })} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-cream/40 px-5 text-base font-bold text-sw-cream hover:bg-sw-forest-deep">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                {t('labQa.title')}
              </button>
              <RefreshPill label={t('common.refresh')} onClick={load} busy={loading} />
            </div>
          </div>
          <div className="shrink-0 text-start sm:text-end">
            <p className="text-[44px] font-bold leading-none tracking-[-0.03em] tabular-nums">{waiting}</p>
            <p className="mt-2 text-sm font-bold text-sw-lime">
              {t('pro3.lab.waitingOnYou')}
            </p>
            <p className="mt-3 text-base tabular-nums text-sw-cream/85">
              {todayBookingsLabel(t, summary.todayBookings)} ·{' '}
              <Currency amount={summary.todayBookingsValuePaise} />
            </p>
          </div>
        </div>
      </section>

      {error && data ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
          <p className="text-base font-semibold text-destructive">{error}</p>
          <button type="button" onClick={load} disabled={loading} aria-busy={loading || undefined} className={pillOutlineClass}>{t('common.retry')}</button>
        </div>
      ) : null}
      {data.total > data.items.length ? (
        <p className="text-sm font-semibold text-sw-muted">{`${data.items.length} / ${data.total}`}</p>
      ) : null}

      {/* Today at a glance + pipeline health */}
      <section className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-4 ${riseClass}`} style={riseStyle(1)}>
        <StatHero
          label={t('v6.lab.todayBookings')}
          value={summary.todayBookings}
          sub={t('pro3.lab.todayValue')}
          spark={bookingsSpark.filter((n) => n > 0).length >= 2 ? bookingsSpark : undefined}
          tone="forest"
          icon={<CalendarClock className="size-5" aria-hidden />}
          action={<button type="button" onClick={() => setView('lab-orders')} className={pillOutlineClass}>{t('common.viewAll')}</button>}
        />
        <StatHero
          label={t('pro3.lab.todayValue')}
          value={<Currency amount={summary.todayBookingsValuePaise} />}
          sub={t('v6.lab.todayValueSub')}
          tone="mint"
          icon={<Wallet className="size-5" aria-hidden />}
          action={<button type="button" onClick={() => setView('lab-orders')} className={pillOutlineClass}>{t('common.viewAll')}</button>}
        />
        <div className="sm:col-span-2">
          <SectionCard title={t('v6.lab.pipeline')} eyebrow={t('v6.lab.pipelineSub', { done: delivered, total: pipelineTotal })} className="@container">
            <div className="flex flex-col gap-5 @min-[620px]:flex-row @min-[620px]:items-center @min-[620px]:gap-6">
              <ProgressRing
                value={pipelineTotal ? Math.round((delivered / pipelineTotal) * 100) : 0}
                label={`${delivered}/${pipelineTotal}`}
                sub={t('lab.status.DELIVERED')}
              />
              <div className="min-w-0 flex-1">
                <ul className="space-y-1.5">
                  {['BOOKED','SAMPLE_COLLECTED','PROCESSING','REPORT_READY','DELIVERED'].map((st) => (
                    <li key={st} className="flex items-center justify-between gap-3 text-base">
                      <span className="text-sw-muted">{t(`lab.status.${st}`) || st}</span>
                      <span className="font-bold tabular-nums text-sw-forest">{safeNum(summary.byStatus[st])}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </SectionCard>
        </div>
      </section>

      {/* Action counts — tap one to open the queue filtered to it */}
      <section aria-label={t('pro3.lab.queueTitle')}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {actions.map((a) => (
            <ActionCountTile
              key={a.status}
              value={a.value}
              label={a.label}
              hint={a.hint}
              onClick={() => setView('lab-orders', { status: a.status })}
            />
          ))}
        </div>
      </section>

      {/* Sample queue — ledger rows, whole row opens the order */}
      <section className={cardClass}>
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Eyebrow>{t('pro3.lab.eyebrowQueue')}</Eyebrow>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-sw-forest">
              {t('pro3.lab.queueTitle')}
            </h2>
            <p className="mt-1 text-base text-sw-muted">{t('pro3.lab.queueCaption')}{activeTotal > queue.length ? ` · ${queue.length} / ${activeTotal}` : ''}</p>
          </div>
          <button
            type="button"
            onClick={() => setView('lab-orders')}
            className={pillOutlineClass}
          >
            {t('common.viewAll')}
            <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden="true" />
          </button>
        </div>

        {queue.length === 0 ? (
          <EmptyArt
            kind="doc"
            title={t('pro3.lab.queueClear')}
            sub={t('pro3.lab.queueClearMsg')}
            action={
              <button type="button" onClick={() => setView('lab-orders')} className={pillOutlineClass}>
                {t('lab.viewOrders')}
              </button>
            }
          />
        ) : (
          <div className="space-y-2">
            {queue.map((order) => (
              <RichRow
                key={order.id}
                icon={<FlaskConical className="size-5" aria-hidden="true" />}
                title={order.patient?.name || t('pro3.lab.patient')}
                sub={`${order.test?.name || '—'} · ${order.homeCollection ? t('lab.homeCollection') : t('pat.labVisit')}`}
                meta={`${order.orderCode} · ${relTimeLabel(order.scheduledAt, t)} · ${fmtDateTime(order.scheduledAt)}`}
                status={t(`lab.status.${order.status}`) || order.status}
                statusTone={order.status === 'REPORT_READY' ? 'ok' : order.status === 'PROCESSING' ? 'info' : 'muted'}
                chevron
                onClick={() => setView('lab-orders', { id: order.id })}
              />
            ))}
          </div>
        )}
      </section>

      <LicencePanel entityType="lab" />
      <AiOpsPanel variant="lab" />
      <LabQa />
    </div>
  )
}
