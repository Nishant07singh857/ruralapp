'use client'

import dynamic from 'next/dynamic'

// Per-order QA tools (release gate, sample rejection, report amendment)
// reachable from each expanded order — previously LabQa was only mounted
// without an orderId on the dashboard, so these tools were unreachable.
const LabQa = dynamic(() => import('./qa').then(m => m.LabQa), { ssr: false })

// Lab orders queue — real APIs only (GET /lab-orders, POST .../status,
// POST/GET .../report). Status actions follow the shared state machine in
// src/lib/lab.ts; the server re-checks every transition.
// Queue-first presentation: action counts filter the ledger, each row
// carries its next step. No tables, no horizontal scroll.

import * as React from 'react'
import {
  Home, MapPin, Phone, Clock, Download,
  Upload, Loader2, FlaskConical, ChevronDown,
} from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { Currency } from '@/components/app/common/states'
import { ErrorState, LoadingState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { useAppStore } from '@/store/app-store'
import { allowedNextStatuses, LAB_ORDER_STATUSES } from '@/lib/lab'
import {
  fetchLabOrders, transitionLabOrder, uploadLabReport, openLabReport,
  type LabOrderItem, type LabProfile, type LabOrdersResponse,
} from './lab-api'
import { toast } from 'sonner'
import { ListToolbar } from '@/components/app/common/list-tools'
import { applyListFilter, statusOptions, type ListSort } from '@/lib/list-tools'
import {
  ActionCountTile, Field, LicenceAlert, PipelineTrack, RefreshPill, relTimeLabel, riseClass, StatusPill,
  todayBookingsLabel,
  cardClass, focusRing, heroClass, inputClass, pillForestClass, pillOutlineClass, safeNum, useInFlightGuard,
} from './lab-ui'
import { EmptyArt } from '@/components/design/empty-art'
import { friendlyError } from '@/lib/friendly-error'
import { fileProblem } from '@/components/app/common/validate'
import { fmtDateTime } from '@/components/app/common/format-date'

const ACTION_KEYS: Record<string, string> = {
  SAMPLE_COLLECTED: 'lab.action.sampleCollected',
  PROCESSING: 'lab.action.startProcessing',
  REPORT_READY: 'pro3.lab.actionMarkReady',
  DELIVERED: 'lab.action.markDelivered',
  CANCELLED: 'lab.action.cancelOrder',
}

export function LabOrdersQueue() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const viewParams = useAppStore((s) => s.viewParams)
  const [orders, setOrders] = React.useState<LabOrderItem[]>([])
  const [lab, setLab] = React.useState<LabProfile | null>(null)
  const [summary, setSummary] = React.useState<LabOrdersResponse['summary'] | null>(null)
  // Dashboard action tiles deep-link here pre-filtered (viewParams.status).
  const [filter, setFilter] = React.useState<string>(
    viewParams.status && (LAB_ORDER_STATUSES as readonly string[]).includes(viewParams.status)
      ? viewParams.status
      : '',
  )
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [expandedId, setExpandedId] = React.useState<string | null>(viewParams.id || null)
  const [collector, setCollector] = React.useState<Record<string, string>>({})
  const [cancelReason, setCancelReason] = React.useState<Record<string, string>>({})
  const fileInputs = React.useRef<Record<string, HTMLInputElement | null>>({})
  const [listQuery, setListQuery] = React.useState('')
  const [listStatus, setListStatus] = React.useState('all')
  const [listSort, setListSort] = React.useState<ListSort>('newest')
  const [total, setTotal] = React.useState(0)
  const guard = useInFlightGuard()
  const loadSeq = React.useRef(0)

  const load = React.useCallback(async (status: string) => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)
    try {
      const data = await fetchLabOrders(status || undefined)
      if (loadSeq.current !== seq) return
      setOrders((data.items || []).filter(Boolean))
      setTotal(safeNum(data.total))
      setSummary(data.summary ? { ...data.summary, byStatus: data.summary.byStatus || {}, todayBookings: safeNum(data.summary.todayBookings), todayBookingsValuePaise: safeNum(data.summary.todayBookingsValuePaise) } : null)
      if (data.lab) setLab(data.lab)
    } catch (e) {
      if (loadSeq.current === seq) setError(friendlyError(e, t('pro3.lab.loadOrdersError')))
    } finally {
      if (loadSeq.current === seq) setLoading(false)
    }
  }, [])

  React.useEffect(() => { load(filter) }, [load, filter])

  const act = async (order: LabOrderItem, status: string) => {
    if (!guard.acquire(`act:${order.id}`)) return
    try { await actInner(order, status) } finally { guard.release(`act:${order.id}`) }
  }
  const actInner = async (order: LabOrderItem, status: string) => {
    if (status === 'CANCELLED' && !(cancelReason[order.id] || '').trim()) {
      toast.error(t('lab.cancelReasonRequired'))
      setExpandedId(order.id)
      return
    }
    if (status === 'SAMPLE_COLLECTED' && !(collector[order.id] || '').trim()) {
      toast.error(t('lab.sampleCollector'))
      setExpandedId(order.id)
      document.getElementById(`collector-${order.id}`)?.focus()
      return
    }
    if (status === 'CANCELLED' && !await confirm(`${t('lab.action.cancelOrder')}: ${order.orderCode} — ${order.patient?.name || ''}?`)) return
    setBusyId(order.id)
    try {
      await transitionLabOrder(order.id, status, {
        cancelReason: status === 'CANCELLED' ? cancelReason[order.id].trim() : undefined,
        sampleCollectorName:
          status === 'SAMPLE_COLLECTED' ? (collector[order.id] || '').trim() || undefined : undefined,
      })
      toast.success(`${order.orderCode}: ${t(`lab.status.${status}`) || status}`)
      await load(filter)
    } catch (e) {
      toast.error(friendlyError(e, t('pro3.lab.statusUpdateError')))
    } finally {
      setBusyId(null)
    }
  }

  const onReportFile = async (order: LabOrderItem, file: File | undefined) => {
    if (!file || !guard.acquire(`upload:${order.id}`)) return
    try { await onReportFileInner(order, file) } finally { guard.release(`upload:${order.id}`) }
  }
  const onReportFileInner = async (order: LabOrderItem, file: File) => {
    const problem = fileProblem(file, { kinds: ['pdf','image'] })
    if (problem) { toast.error(t('common.error')); return }
    if (!await confirm(`${order.hasReport ? t('lab.reuploadReport') : t('lab.uploadReport')}: ${order.patient?.name || ''} · ${order.test?.name || '—'} · ${order.orderCode} — ${file.name}?`)) return
    setBusyId(order.id)
    try {
      await uploadLabReport(order.id, file)
      toast.success(`${t('pro3.lab.reportUploadedToast')} (${order.orderCode})`)
      await load(filter)
    } catch (e) {
      toast.error(friendlyError(e, t('pro3.lab.reportUploadError')))
    } finally {
      setBusyId(null)
    }
  }

  const viewReport = async (order: LabOrderItem) => {
    if (!guard.acquire(`view:${order.id}`)) return
    setBusyId(order.id)
    try {
      await openLabReport(order.id)
    } catch (e) {
      toast.error(friendlyError(e, t('pro3.lab.openReportError')))
    } finally {
      guard.release(`view:${order.id}`)
      setBusyId(null)
    }
  }

  const visibleOrders = applyListFilter(orders, { query: listQuery, status: listStatus, sort: listSort,
        text: (o) => `${o.orderCode} ${o.test?.name ?? ''} ${o.patient?.name ?? ''} ${o.patient?.phone ?? ''} ${o.pincode ?? ''} ${o.address ?? ''}`,
        statusOf: (o) => o.status, dateOf: (o) => o.scheduledAt, nameOf: (o) => o.test?.name ?? o.orderCode })

  if (loading && orders.length === 0) return <LoadingState label={t('common.loading')} showLabel />
  if (error && orders.length === 0) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={() => load(filter)}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  const byStatus = summary?.byStatus || {}
  const waiting =
    safeNum(byStatus.BOOKED) + safeNum(byStatus.SAMPLE_COLLECTED) +
    safeNum(byStatus.PROCESSING) + safeNum(byStatus.REPORT_READY)

  const actions = [
    { status: 'BOOKED', label: t('lab.newRequests'), hint: t('pro3.lab.hintCollect') },
    { status: 'SAMPLE_COLLECTED', label: t('lab.status.SAMPLE_COLLECTED'), hint: t('pro3.lab.hintProcess') },
    { status: 'PROCESSING', label: t('lab.status.PROCESSING'), hint: t('pro3.lab.hintUpload') },
    { status: 'REPORT_READY', label: t('lab.reportsReady'), hint: t('pro3.lab.hintDeliver') },
  ]

  return (
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      {confirmDialog}
      {/* Queue hero: how much work is waiting, one primary way in */}
      <section className={heroClass}>
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <Eyebrow className="text-sw-forest">
              {t('pro3.lab.eyebrowOrders')}{lab ? ` · ${lab.name}` : ''}
            </Eyebrow>
            <h1 className="mt-1.5 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest dark:text-sw-cream sm:text-[2rem]">
              {t('pro3.lab.queueTitle')}
            </h1>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">
              {t('lab.queueSubtitle')}
            </p>
            {summary && (
              <p className="mt-2 text-base font-bold text-sw-forest">
                {todayBookingsLabel(t, summary.todayBookings)}
                {' · '}
                <Currency amount={summary.todayBookingsValuePaise} />
              </p>
            )}
          </div>
          <div className="w-full shrink-0 min-[600px]:w-auto min-[600px]:border-s min-[600px]:border-sw-olive/30 min-[600px]:ps-6">
            <p className="text-4xl font-bold tracking-tight text-sw-forest tabular-nums">
              {waiting}
            </p>
            <p className="mt-1.5 text-sm font-bold text-sw-muted">
              {t('pro3.lab.waitingOnYou')}
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {(byStatus.BOOKED || 0) > 0 ? (
            <ArrowButton onClick={() => setFilter('BOOKED')}>
              {t('pro3.lab.startQueue')}
            </ArrowButton>
          ) : null}
          <RefreshPill label={t('common.refresh')} onClick={() => load(filter)} busy={loading} />
        </div>
      </section>

      {lab && !lab.licenceValid && (
        <LicenceAlert
          reason={lab.licenceBlockReason || t('lab.licenceBlocked')}
          detail={t('pro3.lab.licenceBlockedDetailOrders')}
        />
      )}

      {/* Action counts double as the filter */}
      <section aria-label={t('pro3.lab.filterLabel')}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {actions.map((a) => (
            <ActionCountTile
              key={a.status}
              value={safeNum(byStatus[a.status])}
              label={a.label}
              hint={a.hint}
              active={filter === a.status}
              onClick={() => setFilter(filter === a.status ? '' : a.status)}
            />
          ))}
        </div>
      </section>

      {error && orders.length > 0 ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
          <p className="text-base font-semibold text-destructive">{error}</p>
          <button type="button" onClick={() => load(filter)} disabled={loading} className={pillOutlineClass}>{t('common.retry')}</button>
        </div>
      ) : null}
      {total > orders.length ? (
        <p className="text-sm font-semibold text-sw-muted">{`${orders.length} / ${total}`}</p>
      ) : null}
      <ListToolbar query={listQuery} onQuery={setListQuery} status={listStatus} onStatus={setListStatus}
          statuses={statusOptions(orders, (o) => o.status)} sort={listSort} onSort={setListSort}
          count={visibleOrders.length} total={orders.length}
          placeholder={t('pro3.lab.searchPlaceholder')} />

      {visibleOrders.length === 0 ? (
        <EmptyArt
          kind={filter ? 'search' : 'box'}
          title={filter || listQuery || listStatus !== 'all' ? t('lab.noOrdersInStatus') : t('lab.noOrders')}
          sub={t('pro3.lab.ordersEmptyMsg')}
          action={
            filter || listQuery || listStatus !== 'all' ? (
              <button type="button" onClick={() => { setFilter(''); setListQuery(''); setListStatus('all') }} className={pillOutlineClass}>
                {listQuery || listStatus !== 'all' ? t('v6.doc.common.clearSearch') : t('lab.allStatuses')}
              </button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {visibleOrders.map((o) => {
            const expanded = expandedId === o.id
            const busy = busyId === o.id
            const next = allowedNextStatuses(o.status).filter(
              // REPORT_READY is reached by uploading the report, not a button,
              // unless a report is already stored.
              (s) => s !== 'REPORT_READY' || o.hasReport,
            )
            const canUpload = o.status === 'PROCESSING' || o.status === 'REPORT_READY'
            return (
              <li key={o.id} className={`${cardClass} ${riseClass} transition-[box-shadow,transform] duration-200 hover:shadow-[0_18px_38px_-22px_rgb(11_61_42/0.35)]`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                      <FlaskConical className="h-6 w-6" aria-hidden="true" />
                    </span>
            <div className="min-w-0">
                      <h2 className="text-lg font-semibold leading-snug text-sw-forest">
                        {o.test?.name || '—'}
                      </h2>
                      <p className="mt-0.5 text-base text-sw-muted">
                        {o.patient?.name || t('pro3.lab.patient')} · {o.orderCode}
                      </p>
                    </div>
                  </div>
                  <StatusPill
                    status={o.status}
                    label={t(`lab.status.${o.status}`) || o.status}
                  />
                </div>

        <div className="mt-5 rounded-card bg-sw-sage/70 px-4 py-4">
                  <PipelineTrack status={o.status} labelOf={(st) => t(`lab.status.${st}`) || st} />
                  <p className="mt-3 flex flex-wrap items-center gap-2 text-base text-sw-muted">
                    <Clock className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden="true" />
                    <span>
                      {t('v6.lab.scheduledRel', { when: relTimeLabel(o.scheduledAt, t) })}
                      {o.test?.reportTime ? ` · ${t('lab.reportTime')}: ${o.test.reportTime}` : ''}
                      {o.test?.fastingRequired ? ` · ${t('lab.fastingRequired')}` : ''}
                    </span>
                  </p>
                </div>

                {o.hasReport ? (
          <div className="relative mt-4 overflow-hidden rounded-card border border-sw-hairline bg-sw-card">
            <div className="flex items-center justify-between gap-3 bg-sw-forest px-4 py-2.5 text-sw-cream">
                      <span className="min-w-0 truncate text-base font-bold">{t('pro3.lab.report')} · {o.orderCode}</span>
                      <span aria-hidden="true" className="shrink-0 rounded-full bg-sw-lime px-3 py-0.5 text-sm font-bold text-sw-forest">
                        {t('lab.reportUploaded')}
                      </span>
                    </div>
                    <p className="px-4 py-3 text-base leading-relaxed text-sw-muted">
                      {o.test?.name || '—'} · {o.patient?.name || t('pro3.lab.patient')} · {t('v6.lab.reportReadyHint')}
                    </p>
                  </div>
                ) : null}

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-sw-hairline pt-4 sm:grid-cols-4">
          <div className="col-span-2 min-w-0 sm:col-span-1">
                    <dt className="text-sm font-bold text-sw-muted">{t('pro3.lab.scheduled')}</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 text-base font-bold text-sw-forest">
                      <Clock className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden="true" />
                      <span>{fmtDateTime(o.scheduledAt)}</span>
                    </dd>
                  </div>
          <div className="min-w-0">
                    <dt className="text-sm font-bold text-sw-muted">{t('pat.collection')}</dt>
                    <dd className="mt-0.5">
                      <Sticker tone="cream">
                        {o.homeCollection ? (
                          <><Home className="h-4 w-4" aria-hidden="true" /> {t('lab.homeCollection')}</>
                        ) : (
                          <><MapPin className="h-4 w-4" aria-hidden="true" /> {t('pat.labVisit')}</>
                        )}
                      </Sticker>
                    </dd>
                  </div>
          <div className="min-w-0">
                    <dt className="text-sm font-bold text-sw-muted">{t('pat.sample')}</dt>
                    <dd className="mt-0.5 text-base font-bold capitalize text-sw-forest">
                      {o.test?.sampleType || '—'}
                    </dd>
                  </div>
          <div className="min-w-0">
                    <dt className="text-sm font-bold text-sw-muted">{t('pat.payment')}</dt>
                    <dd className="mt-0.5 text-base font-bold text-sw-forest">
                      <Currency amount={o.price} /> · {t(`order.payment.${o.paymentStatus}`) || o.paymentStatus}
                    </dd>
                  </div>
                </dl>

                {o.homeCollection && o.address && (
                  <p className="mt-3 flex items-start gap-2 text-base leading-relaxed text-sw-muted">
                    <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden="true" />
                    <a className="inline-flex min-h-12 items-center underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address}${o.pincode ? ` ${o.pincode}` : ''}`)}`}>{o.address}{o.pincode ? ` — ${o.pincode}` : ''}</a>
                  </p>
                )}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-sw-hairline pt-4">
                  {next.map((s, i) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy}
                      onClick={() => act(o, s)}
                      className={
                        s === 'CANCELLED'
                          ? 'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-destructive/40 bg-sw-card px-5 text-base font-bold text-destructive transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-destructive/40'
                          : pillForestClass
                      }
                    >
                      {busy && i === 0 && (
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      )}
                      {ACTION_KEYS[s] ? t(ACTION_KEYS[s]) : s}
                    </button>
                  ))}
                  {canUpload && (
                    <>
                      <input
                        ref={(el) => { fileInputs.current[o.id] = el }}
                        type="file"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        className="hidden"
                        aria-label={`${t('lab.uploadReport')}: ${o.orderCode}`}
                        onChange={(e) => {
                          onReportFile(o, e.target.files?.[0])
                          e.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileInputs.current[o.id]?.click()}
                        className={pillOutlineClass}
                      >
                        {busy ? (
                          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="h-5 w-5" aria-hidden="true" />
                        )}
                        {o.hasReport ? t('lab.reuploadReport') : t('lab.uploadReport')}
                      </button>
                    </>
                  )}
                  {o.hasReport && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => viewReport(o)}
                      className={pillOutlineClass}
                    >
                      <Download className="h-5 w-5" aria-hidden="true" />
                      {t('lab.downloadReport')}
                    </button>
                  )}
                  {o.patient?.phone && (
                    <a
                      href={`tel:${o.patient.phone}`}
                      aria-label={`${t('pro3.lab.callPatient')}: ${o.patient.phone}`}
                      className={`${pillOutlineClass} bg-sw-sage`}
                    >
                      <Phone className="h-5 w-5" aria-hidden="true" />
                      {formatPhoneIN(o.patient.phone)}
                    </a>
                  )}
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpandedId(expanded ? null : o.id)}
                    className={`ms-auto inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-4 text-base font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage ${focusRing}`}
                  >
                    {expanded ? t('common.close') : t('common.viewDetails')}
                    <ChevronDown
                      className={`h-5 w-5 motion-safe:transition-transform ${expanded ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {expanded && (
                  <>
          <div className="mt-4 grid gap-4 rounded-card bg-sw-sage p-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 sm:grid-cols-2 sm:p-5">
                    {o.status === 'BOOKED' && (
                      <Field
                        id={`collector-${o.id}`}
                        label={t('lab.sampleCollector')}
                      >
                        <input
                          id={`collector-${o.id}`}
                          value={collector[o.id] || ''}
                          onChange={(e) => setCollector((c) => ({ ...c, [o.id]: e.target.value }))}
                          className={inputClass}
                          autoComplete="off"
                        />
                      </Field>
                    )}
                    {(o.status === 'BOOKED' || o.status === 'SAMPLE_COLLECTED') && (
                      <Field id={`cancel-${o.id}`} label={t('lab.cancelReason')}>
                        <input
                          id={`cancel-${o.id}`}
                          value={cancelReason[o.id] || ''}
                          onChange={(e) => setCancelReason((c) => ({ ...c, [o.id]: e.target.value }))}
                          className={inputClass}
                          autoComplete="off"
                          aria-describedby={`cancel-hint-${o.id}`}
                        />
                        <p id={`cancel-hint-${o.id}`} className="mt-1.5 text-sm text-sw-muted">
                          {t('pro3.lab.cancelReasonHint')}
                        </p>
                      </Field>
                    )}
                    <dl className="space-y-2 text-base text-sw-muted">
              <div className="flex flex-wrap gap-x-2">
                        <dt className="font-bold text-sw-forest">{t('pro3.lab.orderedOn')}</dt>
                        <dd>{fmtDateTime(o.createdAt)}</dd>
                      </div>
              <div className="flex flex-wrap gap-x-2">
                        <dt className="font-bold text-sw-forest">{t('lab.reportTime')}</dt>
                        <dd>{o.test?.reportTime || '—'}</dd>
                      </div>
              <div className="flex flex-wrap gap-x-2">
                        <dt className="font-bold text-sw-forest">{t('pro3.lab.report')}</dt>
                        <dd>{o.hasReport ? t('lab.reportUploaded') : t('lab.reportNotUploaded')}</dd>
                      </div>
                    </dl>
                  </div>
          <div className="mt-4">
                    <LabQa orderId={o.id} orderOnly />
                  </div>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
