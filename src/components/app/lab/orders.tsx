'use client'

// Lab orders queue — real APIs only (GET /lab-orders, POST .../status,
// POST/GET .../report). Status actions follow the shared state machine in
// src/lib/lab.ts; the server re-checks every transition.

import * as React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ClipboardList, RefreshCw, Home, MapPin, Phone, Clock, Download,
  Upload, Loader2, ShieldAlert, FlaskConical,
} from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import {
  EmptyState, LoadingState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { useAppStore } from '@/store/app-store'
import { allowedNextStatuses, LAB_ORDER_STATUSES } from '@/lib/lab'
import {
  fetchLabOrders, transitionLabOrder, uploadLabReport, openLabReport,
  type LabOrderItem, type LabProfile,
} from './lab-api'
import { toast } from 'sonner'
import { useUiMode, ProToolbar, ProBarChart } from '@/components/app/common/pro-mode'
import { applyProFilter, countBy, statusOptions, type ProSort } from '@/lib/ui-mode'
import { WorkVerdict } from '@/components/app/common/work-verdict'


const ACTION_LABELS: Record<string, string> = {
  SAMPLE_COLLECTED: 'Sample Collected / Sample liya',
  PROCESSING: 'Start Processing / Processing shuru',
  REPORT_READY: 'Mark Report Ready',
  DELIVERED: 'Mark Delivered / Report diya',
  CANCELLED: 'Cancel Order',
}

export function LabOrdersQueue() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const [orders, setOrders] = React.useState<LabOrderItem[]>([])
  const [lab, setLab] = React.useState<LabProfile | null>(null)
  const [filter, setFilter] = React.useState<string>('')
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [expandedId, setExpandedId] = React.useState<string | null>(viewParams.id || null)
  const [collector, setCollector] = React.useState<Record<string, string>>({})
  const [cancelReason, setCancelReason] = React.useState<Record<string, string>>({})
  const fileInputs = React.useRef<Record<string, HTMLInputElement | null>>({})
  const { isPro } = useUiMode()
  const [proQuery, setProQuery] = React.useState('')
  const [proStatus, setProStatus] = React.useState('all')
  const [proSort, setProSort] = React.useState<ProSort>('newest')


  const load = React.useCallback(async (status: string) => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchLabOrders(status || undefined)
      setOrders(data.items || [])
      if (data.lab) setLab(data.lab)
    } catch (e: any) {
      setError(e.message || 'Could not load lab orders')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load(filter) }, [load, filter])

  const act = async (order: LabOrderItem, status: string) => {
    if (status === 'CANCELLED' && !(cancelReason[order.id] || '').trim()) {
      toast.error('Cancel ka karan likhen / Enter a cancel reason first')
      setExpandedId(order.id)
      return
    }
    setBusyId(order.id)
    try {
      await transitionLabOrder(order.id, status, {
        cancelReason: status === 'CANCELLED' ? cancelReason[order.id].trim() : undefined,
        sampleCollectorName:
          status === 'SAMPLE_COLLECTED' ? (collector[order.id] || '').trim() || undefined : undefined,
      })
      toast.success(`${order.orderCode}: ${t(`lab.status.${status}`) || status}`)
      await load(filter)
    } catch (e: any) {
      toast.error(e.message || 'Status update failed')
    } finally {
      setBusyId(null)
    }
  }

  const onReportFile = async (order: LabOrderItem, file: File | undefined) => {
    if (!file) return
    setBusyId(order.id)
    try {
      await uploadLabReport(order.id, file)
      toast.success(`Report upload ho gayi — mareez ko suchna bhej di / Report uploaded, patient notified (${order.orderCode})`)
      await load(filter)
    } catch (e: any) {
      toast.error(e.message || 'Report upload failed')
    } finally {
      setBusyId(null)
    }
  }

  const viewReport = async (order: LabOrderItem) => {
    setBusyId(order.id)
    try {
      await openLabReport(order.id)
    } catch (e: any) {
      toast.error(e.message || 'Could not open report')
    } finally {
      setBusyId(null)
    }
  }

  const visibleOrders = isPro
    ? applyProFilter(orders, { query: proQuery, status: proStatus, sort: proSort,
        text: (o) => `${o.orderCode} ${o.test?.name ?? ''} ${o.pincode ?? ''} ${o.address ?? ''}`,
        statusOf: (o) => o.status, dateOf: (o) => o.scheduledAt, nameOf: (o) => o.test?.name ?? o.orderCode })
    : orders

  if (loading && orders.length === 0) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={() => load(filter)} />

  return (
    <div className={isPro ? 'pro-dense space-y-3 pb-8' : 'space-y-4 pb-8'}>
<WorkVerdict
        eyebrow={`लैब${lab ? ` · ${lab.name}` : ''}`}
        value={orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status)).length}
        sentence="sample जाँच में हैं"
        sub={`${orders.filter((o) => o.status === 'REPORT_READY').length} report तैयार · sample collection से report तक, हर step यहीं से`}
        hisaab={`आज का हिसाब — report गए ${orders.filter((o) => o.status === 'DELIVERED').length} · कुल order ${orders.length}`}
        action={<Button variant="outline" size="sm" onClick={() => load(filter)} aria-label={t('common.refresh')}><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span></Button>}
      />

      {lab && !lab.licenceValid && (
        <div role="alert" className="rounded-lg border border-border bg-secondary p-3 flex items-start gap-2 text-warning text-sm">
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {lab.licenceBlockReason}. Naye sample/processing band hain; taiyar report
            upload/deliver kar sakte hain. / New collection and processing are blocked
            until verification; ready reports can still be uploaded and delivered.
          </span>
        </div>
      )}

      <div className="flex gap-1.5 flex-wrap" role="tablist" aria-label="Filter by status">
        <Button size="sm" variant={filter === '' ? 'default' : 'outline'} onClick={() => setFilter('')}>
          Sab / All
        </Button>
        {LAB_ORDER_STATUSES.map((s) => (
          <Button key={s} size="sm" variant={filter === s ? 'default' : 'outline'} onClick={() => setFilter(s)}>
            {t(`lab.status.${s}`) || s}
          </Button>
        ))}
      </div>

      {isPro && <ProToolbar query={proQuery} onQuery={setProQuery} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(orders, (o) => o.status)} sort={proSort} onSort={setProSort}
        count={visibleOrders.length} total={orders.length} placeholder="Search code / test / pincode…  ( / )" />}
      {isPro && <ProBarChart title="Lab orders by status" data={countBy(orders, (o) => o.status)} />}

      {visibleOrders.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={filter ? 'Is status mein koi order nahi / No orders in this status' : 'Abhi koi order nahi / No orders yet'}
          message="Mareez ke booking karte hi order yahan aayega. / New patient bookings will appear here."
        />
      ) : (
        <div className="space-y-3">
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
              <Card key={o.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <div className="font-semibold flex items-center gap-1.5">
                        <FlaskConical className="h-4 w-4 text-success shrink-0" />
                        {o.test.name}
                      </div>
                      <div className="text-[13px] text-muted-foreground mt-0.5">
                        {o.orderCode} • {o.patient?.name || 'Patient'}
                        {o.patient?.phone ? ` • ${o.patient.phone}` : ''}
                      </div>
                    </div>
                    <StatusBadge status={o.status} label={t(`lab.status.${o.status}`) || o.status} />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <div className="text-muted-foreground">Scheduled</div>
                      <div className="font-medium flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(o.scheduledAt).toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">{t('pat.collection')}</div>
                      <div className="font-medium inline-flex items-center gap-1">
                        {o.homeCollection ? <><Home className="h-3 w-3 text-success" /> {t('pat.home')}</> : <><MapPin className="h-3 w-3" /> {t('pat.labVisit')}</>}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">{t('pat.sample')}</div>
                      <div className="font-medium capitalize">{o.test.sampleType || '—'}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">{t('pat.payment')}</div>
                      <div className="font-medium">
                        <Currency amount={o.price} /> • {o.paymentStatus}
                      </div>
                    </div>
                  </div>

                  {o.homeCollection && o.address && (
                    <div className="text-[13px] text-muted-foreground flex items-start gap-1.5">
                      <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                      <span>{o.address}{o.pincode ? ` — ${o.pincode}` : ''}</span>
                    </div>
                  )}
                  {o.patient?.phone && (
                    <a href={`tel:${o.patient.phone}`} className="text-xs text-primary inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {o.patient.phone}
                    </a>
                  )}

                  <div className="flex items-center gap-2 flex-wrap pt-1.5 border-t border-border/40">
                    {next.map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        variant={s === 'CANCELLED' ? 'outline' : 'default'}
                        disabled={busy}
                        onClick={() => act(o, s)}
                      >
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {ACTION_LABELS[s] || s}
                      </Button>
                    ))}
                    {canUpload && (
                      <>
                        <input
                          ref={(el) => { fileInputs.current[o.id] = el }}
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp"
                          className="hidden"
                          aria-label={`Report file for ${o.orderCode}`}
                          onChange={(e) => {
                            onReportFile(o, e.target.files?.[0])
                            e.target.value = ''
                          }}
                        />
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => fileInputs.current[o.id]?.click()}>
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          {o.hasReport ? 'Report Dobara Upload / Re-upload' : 'Report Upload Karen'}
                        </Button>
                      </>
                    )}
                    {o.hasReport && (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => viewReport(o)}>
                        <Download className="h-3.5 w-3.5" /> {t('lab.downloadReport')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setExpandedId(expanded ? null : o.id)}>
                      {expanded ? t('common.close') : t('common.viewDetails')}
                    </Button>
                  </div>

                  {expanded && (
                    <div className="grid sm:grid-cols-2 gap-3 border-t border-border/40 pt-3">
                      {o.status === 'BOOKED' && (
                        <div className="space-y-1.5">
                          <Label htmlFor={`collector-${o.id}`}>Sample lene wale ka naam / Sample collector (optional)</Label>
                          <Input
                            id={`collector-${o.id}`}
                            value={collector[o.id] || ''}
                            onChange={(e) => setCollector((c) => ({ ...c, [o.id]: e.target.value }))}
                            className="min-h-11"
                            autoComplete="off"
                          />
                        </div>
                      )}
                      {(o.status === 'BOOKED' || o.status === 'SAMPLE_COLLECTED') && (
                        <div className="space-y-1.5">
                          <Label htmlFor={`cancel-${o.id}`}>Cancel ka karan / Cancel reason (cancel ke liye zaruri)</Label>
                          <Input
                            id={`cancel-${o.id}`}
                            value={cancelReason[o.id] || ''}
                            onChange={(e) => setCancelReason((c) => ({ ...c, [o.id]: e.target.value }))}
                            className="min-h-11"
                            autoComplete="off"
                          />
                        </div>
                      )}
                      <div className="text-xs text-muted-foreground space-y-1">
                        <div>Ordered: {new Date(o.createdAt).toLocaleString('en-IN')}</div>
                        <div>Report time: {o.test.reportTime || '—'}</div>
                        <div>
                          Report: {o.hasReport ? 'Upload ho chuki hai / Uploaded (private)' : 'Abhi upload nahi / Not uploaded yet'}
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
