'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  ArrowLeft,
  Download,
  FlaskConical,
  MapPin,
  RefreshCw,
  Home,
  Clock,
  Check,
  CalendarCheck,
  Droplet,
  FileCheck2,
  PackageCheck,
  ChevronDown,
  XCircle,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { openLabReport, transitionLabOrder } from '@/components/app/lab/lab-api'
import { EmptyArt, fmtDate, fmtDateTime, statusLabel } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface LabOrder {
  id: string
  orderCode: string
  status: string
  scheduledAt: string
  homeCollection: boolean
  address: string | null
  pincode: string | null
  price: number
  paymentStatus: string
  hasReport: boolean
  reportAvailable: boolean
  createdAt: string
  test: { id: string; name: string; sampleType: string | null; reportTime: string | null }
  lab: { id: string; name: string; address: string; city: string | null }
}

const TIMELINE = ['BOOKED', 'SAMPLE_COLLECTED', 'PROCESSING', 'REPORT_READY', 'DELIVERED']

const STAGE_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  BOOKED: CalendarCheck,
  SAMPLE_COLLECTED: Droplet,
  PROCESSING: FlaskConical,
  REPORT_READY: FileCheck2,
  DELIVERED: PackageCheck,
}

export function LabOrdersView() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const initialId = viewParams.id
  const [orders, setOrders] = React.useState<LabOrder[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [expandedId, setExpandedId] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [confirmCancelId, setConfirmCancelId] = React.useState<string | null>(null)

  const downloadReport = async (o: LabOrder) => {
    setBusyId(o.id)
    try {
      // Ownership-checked signed URL (5 min) — reports are never public links.
      await openLabReport(o.id)
    } catch (e: any) {
      toast.error(friendlyError(e, t('pat2.labOrders.downloadError')))
    } finally {
      setBusyId(null)
    }
  }

  const cancelOrder = async (o: LabOrder) => {
    setBusyId(o.id)
    try {
      await transitionLabOrder(o.id, 'CANCELLED')
      toast.success(t('pat2.labOrders.cancelledToast'))
      await load()
    } catch (e: any) {
      toast.error(friendlyError(e, t('pat2.labOrders.cancelError')))
    } finally {
      setBusyId(null)
    }
  }

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: LabOrder[] }>('/lab-orders')
      setOrders(data.items || [])
      if (initialId) setExpandedId(initialId)
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [initialId])

  React.useEffect(() => { load() }, [load])

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={load}>
            {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }

  return (
    <div className="space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => setView('labs')}
            aria-label={t('common.back')}
            className="shrink-0"
          >
            <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />
          </Button>
          <div>
            <Eyebrow>{t('pat2.labOrders.eyebrow')}</Eyebrow>
            <h1 className="mt-1 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
              {t('lab.myOrders')}
            </h1>
            <p className="mt-1.5 text-base text-sw-muted">{t('pat.labOrdersSub')}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="size-5" aria-hidden />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </header>

      {orders.length === 0 ? (
        <EmptyArt kind="chart"
         
          title={t('lab.empty')}
          sub={t('pat2.labOrders.emptyBody')}
          action={
            <ArrowButton onClick={() => setView('labs')}>
              {t('lab.title')}
            </ArrowButton>
          }
        />
      ) : (
        <div className="space-y-4">
          {orders.map((o) => {
            const expanded = expandedId === o.id
            const currentIdx = TIMELINE.indexOf(o.status)
            const cancelled = o.status === 'CANCELLED'
            return (
              <article
                key={o.id}
                className="p-card p-rise space-y-5 p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden
                      className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest"
                    >
                      <FlaskConical className="size-7" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-xl leading-snug font-semibold text-sw-forest">
                        {o.test.name}
                      </h2>
                      <p className="mt-0.5 text-sm text-sw-muted">
                        {o.orderCode} · {o.lab.name}
                      </p>
                    </div>
                  </div>
                  <StatusBadge
                    status={o.status}
                    label={statusLabel(t, 'lab.status', o.status)}
                  />
                </div>

                {o.reportAvailable && (
                  <div className="flex flex-col gap-4 rounded-card bg-sw-mint p-5 sm:flex-row sm:items-center">
                    <span
                      aria-hidden
                      className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest"
                    >
                      <FileCheck2 className="size-7" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-lg font-semibold text-sw-forest">
                        {t('pat2.labOrders.reportReadyTitle')}
                      </p>
                      <p className="mt-0.5 text-base leading-relaxed text-sw-muted">
                        {t('pat2.labOrders.reportReadyBody')}
                      </p>
                    </div>
                    <ArrowButton
                      variant="lime"
                      disabled={busyId === o.id}
                      onClick={() => downloadReport(o)}
                      className="shrink-0"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Download className="size-5" aria-hidden />
                        {t('lab.downloadReport')}
                      </span>
                    </ArrowButton>
                  </div>
                )}

                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div>
                    <dt className="text-sm text-sw-muted">{t('pat.scheduled')}</dt>
                    <dd className="mt-0.5 inline-flex items-center gap-1.5 text-base font-semibold text-sw-forest">
                      <Clock className="size-5 text-sw-olive" aria-hidden />
                      {fmtDate(o.scheduledAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-sw-muted">{t('pat.sample')}</dt>
                    <dd className="mt-0.5 text-base font-semibold capitalize text-sw-forest">
                      {o.test.sampleType || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-sw-muted">{t('pat.collection')}</dt>
                    <dd className="mt-0.5 inline-flex items-center gap-1.5 text-base font-semibold text-sw-forest">
                      {o.homeCollection ? (
                        <>
                          <Home className="size-5 text-sw-olive" aria-hidden />
                          {t('pat.home')}
                        </>
                      ) : (
                        <>
                          <MapPin className="size-5 text-sw-olive" aria-hidden />
                          {t('pat.labVisit')}
                        </>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-sw-muted">{t('pat.payment')}</dt>
                    <dd className="mt-0.5 text-base font-semibold text-sw-forest">
                      {statusLabel(t, 'order.payment', o.paymentStatus)}
                    </dd>
                  </div>
                </dl>

                {o.homeCollection && o.address && (
                  <p className="flex items-start gap-2 text-base text-sw-muted">
                    <MapPin className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
                    <span>
                      {o.address}
                      {o.pincode ? ` — ${o.pincode}` : ''}
                    </span>
                  </p>
                )}

                {/* Stage timeline */}
                <div>
                  <p className="sw-eyebrow mb-4">
                    {t('lab.timeline')}
                  </p>
                  {cancelled ? (
                    <p className="flex items-center gap-2.5 rounded-card bg-sw-sage p-4 text-base font-medium text-sw-forest">
                      <XCircle className="size-6 shrink-0 text-destructive" aria-hidden />
                      {t('lab.status.CANCELLED')}
                    </p>
                  ) : (
                    <ol className="grid grid-cols-5">
                      {TIMELINE.map((s, idx) => {
                        const done = currentIdx > idx
                        const isCurrent = o.status === s
                        const StageIcon = STAGE_ICON[s]
                        return (
                          <li
                            key={s}
                            aria-current={isCurrent ? 'step' : undefined}
                            className="relative flex flex-col items-center px-0.5 text-center"
                          >
                            {idx > 0 && (
                              <span
                                aria-hidden
                                className={`absolute top-5 end-1/2 sm:top-6 h-0.5 w-full ${
                                  done || isCurrent ? 'bg-sw-forest' : 'bg-sw-hairline'
                                }`}
                              />
                            )}
                            <span
                              aria-hidden
                              className={`relative z-10 flex size-10 items-center justify-center rounded-full sm:size-12 ${
                                done
                                  ? 'bg-sw-forest text-sw-lime'
                                  : isCurrent
                                    ? 'bg-sw-lime text-sw-forest ring-4 ring-sw-mint'
                                    : 'bg-sw-sage text-sw-muted'
                              }`}
                            >
                              {done ? (
                                <Check className="size-6" />
                              ) : (
                                <StageIcon className="size-6" />
                              )}
                            </span>
                            <span
                              className={`mt-2 text-sm leading-snug break-words ${
                                isCurrent
                                  ? 'font-semibold text-sw-forest'
                                  : done
                                    ? 'font-medium text-sw-forest'
                                    : 'text-sw-muted'
                              }`}
                            >
                              {statusLabel(t, 'lab.status', s)}
                            </span>
                          </li>
                        )
                      })}
                    </ol>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sw-hairline pt-4">
                  <span className="text-xl font-semibold tabular-nums text-sw-forest">
                    <Currency amount={o.price} />
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {o.status === 'BOOKED' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10"
                        disabled={busyId === o.id}
                        onClick={() => {
                          if (confirmCancelId === o.id) { setConfirmCancelId(null); cancelOrder(o) }
                          else setConfirmCancelId(o.id)
                        }}
                      >
                        {confirmCancelId === o.id ? t('pat.cancelLabConfirm') : t('common.cancel')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId(expanded ? null : o.id)}
                    >
                      {expanded ? t('common.close') : t('common.viewDetails')}
                      <ChevronDown
                        className={`size-5 transition-transform ${expanded ? 'rotate-180' : ''}`}
                        aria-hidden
                      />
                    </Button>
                  </div>
                </div>

                {expanded && (
                  <dl className="space-y-2.5 rounded-card bg-sw-sage p-5 text-base">
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-semibold text-sw-forest">{t('lab.lab')}:</dt>
                      <dd className="text-sw-muted">
                        {o.lab.name}, {o.lab.address}
                        {o.lab.city ? `, ${o.lab.city}` : ''}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-semibold text-sw-forest">{t('lab.test')}:</dt>
                      <dd className="text-sw-muted">
                        {o.test.name} ({t('lab.reportTime')}: {o.test.reportTime || '—'})
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-semibold text-sw-forest">
                        {t('pat2.labOrders.orderedOn')}:
                      </dt>
                      <dd className="text-sw-muted">
                        {fmtDateTime(o.createdAt)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2">
                      <dt className="font-semibold text-sw-forest">{t('pat.payment')}:</dt>
                      <dd>
                        <Badge variant="sticker">{statusLabel(t, 'order.payment', o.paymentStatus)}</Badge>
                      </dd>
                    </div>
                  </dl>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
