'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  ArrowLeft, Beaker, Download, FlaskConical, MapPin, RefreshCw, Home, User, Clock, CheckCircle2, FileText,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { openLabReport, transitionLabOrder } from '@/components/app/lab/lab-api'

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

  const downloadReport = async (o: LabOrder) => {
    setBusyId(o.id)
    try {
      // Ownership-checked signed URL (5 min) — reports are never public links.
      await openLabReport(o.id)
    } catch (e: any) {
      toast.error(e.message || 'Report download nahi ho paya / Could not download report')
    } finally {
      setBusyId(null)
    }
  }

  const cancelOrder = async (o: LabOrder) => {
    setBusyId(o.id)
    try {
      await transitionLabOrder(o.id, 'CANCELLED')
      toast.success('Booking cancel ho gayi / Booking cancelled')
      await load()
    } catch (e: any) {
      toast.error(e.message || 'Cancel nahi ho paya / Could not cancel')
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
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [initialId])

  React.useEffect(() => { load() }, [load])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setView('labs')}
            aria-label={t('common.back')}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
              <Beaker className="h-5 w-5 text-teal-700" />
              {t('lab.myOrders')}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">{t('pat.labOrdersSub')}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          icon={Beaker}
          title={t('lab.empty')}
          message="Browse verified labs and book a test to get started."
          actionLabel={t('lab.title')}
          onAction={() => setView('labs')}
        />
      ) : (
        <div className="space-y-3">
          {orders.map((o) => {
            const expanded = expandedId === o.id
            const currentIdx = TIMELINE.indexOf(o.status)
            return (
              <Card key={o.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        <FlaskConical className="h-4 w-4 text-teal-700 shrink-0" />
                        {o.test.name}
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                        {o.orderCode} • {o.lab.name}
                      </div>
                    </div>
                    <StatusBadge
                      status={o.status}
                      label={t(`lab.status.${o.status}`) || o.status.replace(/_/g, ' ')}
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="text-muted-foreground">{t('pat.scheduled')}</div>
                      <div className="font-medium flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(o.scheduledAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-muted-foreground">{t('pat.sample')}</div>
                      <div className="font-medium capitalize">{o.test.sampleType || '—'}</div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-muted-foreground">{t('pat.collection')}</div>
                      <div className="font-medium inline-flex items-center gap-1">
                        {o.homeCollection ? (
                          <>
                            <Home className="h-3 w-3 text-teal-700" /> {t('pat.home')}</>
                        ) : (
                          <>
                            <MapPin className="h-3 w-3" /> {t('pat.labVisit')}</>
                        )}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-muted-foreground">{t('pat.payment')}</div>
                      <div className="font-medium">{o.paymentStatus}</div>
                    </div>
                  </div>

                  {o.homeCollection && o.address && (
                    <div className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                      <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                      <span className="line-clamp-1">{o.address}{o.pincode ? ` — ${o.pincode}` : ''}</span>
                    </div>
                  )}

                  {/* Timeline */}
                  <div>
                    <div className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1">
                      <FileText className="h-3 w-3" />
                      {t('lab.timeline')}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {TIMELINE.map((s, idx) => {
                        const done = currentIdx >= idx
                        const isCurrent = o.status === s
                        return (
                          <React.Fragment key={s}>
                            <div
                              className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border ${
                                isCurrent
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold'
                                  : done
                                    ? 'bg-emerald-50/60 text-emerald-700/80 border-emerald-200/60'
                                    : 'bg-muted text-muted-foreground border-border/60'
                              }`}
                            >
                              {done ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <div className="h-3 w-3 rounded-full border border-current opacity-50" />
                              )}
                              <span className="capitalize">{t(`lab.status.${s}`) || s.replace(/_/g, ' ').toLowerCase()}</span>
                            </div>
                            {idx < TIMELINE.length - 1 && (
                              <div className={`h-px w-4 ${done ? 'bg-emerald-300' : 'bg-border/60'}`} />
                            )}
                          </React.Fragment>
                        )
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-border/40 gap-2 flex-wrap">
                    <span className="font-semibold"><Currency amount={o.price} /></span>
                    <div className="flex items-center gap-2">
                      {o.reportAvailable && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === o.id}
                          onClick={() => downloadReport(o)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          {t('lab.downloadReport')}
                        </Button>
                      )}
                      {o.status === 'BOOKED' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === o.id}
                          onClick={() => cancelOrder(o)}
                        >
                          Cancel
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setExpandedId(expanded ? null : o.id)}
                        aria-label={expanded ? 'Collapse' : 'Expand'}
                      >
                        <User className="h-3.5 w-3.5" />
                        {expanded ? t('common.close') : t('common.viewDetails')}
                      </Button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="text-xs text-muted-foreground border-t border-border/40 pt-2 space-y-1">
                      <div><span className="font-medium text-foreground">Lab:</span> {o.lab.name}, {o.lab.address}{o.lab.city ? `, ${o.lab.city}` : ''}</div>
                      <div><span className="font-medium text-foreground">Test:</span> {o.test.name} (Report time: {o.test.reportTime || '—'})</div>
                      <div><span className="font-medium text-foreground">Ordered on:</span> {new Date(o.createdAt).toLocaleString()}</div>
                      <div><span className="font-medium text-foreground">Payment:</span> <Badge variant="outline" className="ml-1 text-[10px]">{o.paymentStatus}</Badge></div>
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
