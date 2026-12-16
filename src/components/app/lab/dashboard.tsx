'use client'

import dynamic from 'next/dynamic'

const LabQa = dynamic(() => import('./qa').then(m => m.LabQa), { ssr: false })

// Lab dashboard — queue-first. Real data from GET /api/v1/lab-orders
// (summary + recent). The centre of the screen is today's sample queue;
// the counts above it are tappable actions that open the orders queue
// pre-filtered to that status. Loading, error and empty states explicit.

import * as React from 'react'
import { ArrowRight, Award, Beaker, FlaskConical, Microscope } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Currency } from '@/components/app/common/states'
import { EmptyState, ErrorState, LoadingState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { useAppStore } from '@/store/app-store'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { fetchLabOrders, type LabOrdersResponse } from './lab-api'
import {
  ActionCountTile, LicenceAlert, RefreshPill, StatusPill,
  cardClass, focusRing, heroClass, pillOutlineClass,
} from './lab-ui'

const ACTIVE_STATUSES = ['BOOKED', 'SAMPLE_COLLECTED', 'PROCESSING', 'REPORT_READY']

export function LabDashboard() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [data, setData] = React.useState<LabOrdersResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await fetchLabOrders())
    } catch (e: any) {
      setError(e.message || t('pro3.lab.loadOrdersError'))
    } finally {
      setLoading(false)
    }
    // t is stable enough for the fallback string; load identity is kept
    // so the mount effect below does not refetch on language change.
  }, [])

  React.useEffect(() => { load() }, [load])

  if (loading) return <LoadingState label={t('common.loading')} showLabel />
  if (error) {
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

  const actions = [
    {
      status: 'BOOKED',
      value: summary.byStatus.BOOKED || 0,
      label: t('lab.newRequests'),
      hint: t('pro3.lab.hintCollect'),
    },
    {
      status: 'SAMPLE_COLLECTED',
      value: summary.byStatus.SAMPLE_COLLECTED || 0,
      label: t('lab.status.SAMPLE_COLLECTED'),
      hint: t('pro3.lab.hintProcess'),
    },
    {
      status: 'PROCESSING',
      value: summary.byStatus.PROCESSING || 0,
      label: t('lab.status.PROCESSING'),
      hint: t('pro3.lab.hintUpload'),
    },
    {
      status: 'REPORT_READY',
      value: summary.byStatus.REPORT_READY || 0,
      label: t('lab.reportsReady'),
      hint: t('pro3.lab.hintDeliver'),
    },
  ]

  return (
    <div className="space-y-5 pb-8 text-sw-ink sm:space-y-6">
      <LicencePanel entityType="lab" />

      {lab && !lab.licenceValid && (
        <LicenceAlert
          reason={lab.licenceBlockReason || t('lab.licenceBlocked')}
          detail={t('pro3.lab.licenceBlockedDetail')}
        />
      )}

      {/* Hero: who this lab is + today's bookings, one primary action */}
      <section className={heroClass}>
        <Eyebrow className="text-sw-forest">{t('pro3.lab.eyebrowQueue')}</Eyebrow>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {lab?.name || t('lab.dashboard')}
          </h1>
          {lab?.nabl?.verified && (
            <Sticker tone="lime">
              <Award className="h-4 w-4" aria-hidden="true" />
              NABL {lab.nabl.number}
            </Sticker>
          )}
        </div>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-muted">
          {t('lab.queueSubtitle')}
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-sw-muted">
          <span className="font-semibold text-sw-forest">
            {t('lab.todayBookingsValue', { count: summary.todayBookings })}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {t('pro3.lab.todayValue')}{' '}
            <span className="font-semibold text-sw-forest">
              <Currency amount={summary.todayBookingsValuePaise} />
            </span>
          </span>
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <ArrowButton onClick={() => setView('lab-orders')}>
            {t('pro3.lab.openQueue')}
          </ArrowButton>
          <button
            type="button"
            onClick={() => setView('lab-tests')}
            className={pillOutlineClass}
          >
            <Beaker className="h-5 w-5" aria-hidden="true" />
            {t('pro3.lab.manageTests')}
          </button>
          <RefreshPill label={t('common.refresh')} onClick={load} />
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
            <h2 className="mt-1.5 text-2xl font-medium tracking-tight text-sw-forest">
              {t('pro3.lab.queueTitle')}
            </h2>
            <p className="mt-1 text-base text-sw-muted">{t('pro3.lab.queueCaption')}</p>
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
          <EmptyState
            icon={<Microscope />}
            title={t('pro3.lab.queueClear')}
            description={t('pro3.lab.queueClearMsg')}
            action={
              <button
                type="button"
                onClick={() => setView('lab-orders')}
                className={pillOutlineClass}
              >
                {t('lab.viewOrders')}
              </button>
            }
          />
        ) : (
          <ul className="divide-y divide-sw-hairline">
            {queue.map((order) => (
              <li key={order.id}>
                <button
                  type="button"
                  onClick={() => setView('lab-orders', { id: order.id })}
                  aria-label={`${t('pro3.lab.openOrder')}: ${order.test.name}, ${order.orderCode}`}
                  className={`flex min-h-20 w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-[1.25rem] px-2 py-4 text-start transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage ${focusRing}`}
                >
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                    <FlaskConical className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate text-lg font-semibold text-sw-forest">
                      {order.patient?.name || t('pro3.lab.patient')}
                    </span>
                    <span className="block truncate text-base text-sw-muted">
                      {order.test.name}
                    </span>
                    <span className="mt-0.5 block text-sm text-sw-muted">
                      {order.orderCode} ·{' '}
                      {new Date(order.scheduledAt).toLocaleString('en-IN')}
                    </span>
                  </span>
                  <Sticker tone="sage">
                    {order.homeCollection ? t('lab.homeCollection') : t('pat.labVisit')}
                  </Sticker>
                  <StatusPill
                    status={order.status}
                    label={t(`lab.status.${order.status}`) || order.status}
                  />
                  <span
                    aria-hidden="true"
                    className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest"
                  >
                    <ArrowRight className="h-5 w-5 rtl:-scale-x-100" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AiOpsPanel variant="lab" />
      <LabQa />
    </div>
  )
}
