'use client'

import dynamic from 'next/dynamic'

const LabQa = dynamic(() => import('./qa').then(m => m.LabQa), { ssr: false })

// Lab dashboard — real data from GET /api/v1/lab-orders (summary + recent).
// Loading, error and empty states are explicit.

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Microscope, Beaker, FileText, ClipboardList, Activity, ArrowRight,
  User, MapPin, RefreshCw, ShieldAlert, Award,
} from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmptyState, LoadingState, ErrorState, StatusBadge, Currency } from '@/components/app/common/states'
import { useAppStore } from '@/store/app-store'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { fetchLabOrders, type LabOrdersResponse } from './lab-api'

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
      setError(e.message || 'Could not load lab orders')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!data) return null

  const { summary, lab } = data
  const recent = data.items.slice(0, 10)
  const pendingSamples = (summary.byStatus.BOOKED || 0) + (summary.byStatus.SAMPLE_COLLECTED || 0)

  const stats = [
    { icon: Activity, value: summary.byStatus.BOOKED || 0, label: 'New Requests / Naye orders', cls: 'text-primary' },
    { icon: MapPin, value: pendingSamples, label: 'Samples Pending / Sample baki', cls: 'text-haldi-ink' },
    { icon: FileText, value: summary.byStatus.REPORT_READY || 0, label: 'Reports Ready / Report taiyar', cls: 'text-primary' },
    { icon: ClipboardList, value: summary.todayBookings, label: "Today's Bookings / Aaj ke booking", cls: 'text-info' },
  ]

  return (
    <div className="space-y-6 pb-8">
      <LicencePanel entityType="lab" />

      {lab && !lab.licenceValid && (
        <div role="alert" className="rounded-lg border border-haldi bg-secondary p-3 flex items-start gap-2 text-foreground text-sm">
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {lab.licenceBlockReason}. Sample collection aur processing tab tak band rahenge
            jab tak licence verify na ho. / Collection and processing stay blocked until
            your licence is verified; existing reports can still be uploaded and delivered.
          </span>
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 flex-wrap">
            <Microscope className="h-6 w-6 text-primary" />
            {lab?.name || 'Lab Dashboard'}
            {lab?.nabl?.verified && (
              <Badge variant="outline" className="text-[13px] text-primary bg-accent border-rekha">
                <Award className="h-3 w-3 mr-1" />
                NABL {lab.nabl.number}
              </Badge>
            )}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Manage test requests, sample collections, and reports.
            {' '}Aaj ki booking value: <Currency amount={summary.todayBookingsValuePaise} />
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4 mr-2" /> {t('common.refresh')}
          </Button>
          <Button variant="outline" onClick={() => setView('lab-tests')}>
            <Beaker className="h-4 w-4 mr-2" /> Manage Tests
          </Button>
          <Button onClick={() => setView('lab-orders')}>
            <ClipboardList className="h-4 w-4 mr-2" /> View All Orders
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardContent className="p-4 flex flex-col items-center justify-center text-center h-full">
              <s.icon className={`h-8 w-8 mb-2 opacity-80 ${s.cls}`} />
              <p className="text-3xl font-bold">{s.value}</p>
              <p className="text-sm font-medium text-muted-foreground mt-1">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-lg">Recent Test Orders</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {recent.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Microscope}
                title="Abhi koi order nahi / No orders yet"
                message="Jab mareez test book karega, order yahan dikhega. / Patient bookings will appear here."
              />
            </div>
          ) : (
            <div className="divide-y">
              {recent.map((order) => (
                <div key={order.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-muted/50 transition-colors">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold truncate">{order.patient?.name || 'Patient'}</h4>
                      <p className="text-sm text-muted-foreground truncate">{order.test.name}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                          {order.homeCollection ? 'Home Collection' : 'Lab Visit'}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {order.orderCode} • {new Date(order.scheduledAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={order.status} label={t(`lab.status.${order.status}`) || order.status} />
                    <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setView('lab-orders', { id: order.id })}>
                      Open <ArrowRight className="h-4 w-4 ml-1" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <AiOpsPanel variant="lab" />
      <LabQa />
    </div>
  )
}
