'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Megaphone, RefreshCw, MapPin, Clock, MessageCircle, ChevronRight, User, FileText,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { useUiMode, ProToolbar, ProBarChart } from '@/components/app/common/pro-mode'
import { applyProFilter, countBy, statusOptions, type ProSort } from '@/lib/ui-mode'
import { WorkVerdict } from '@/components/app/common/work-verdict'


interface PharmacyResponse {
  id: string
  pharmacyId: string
  status: string
}

interface MedicineRequest {
  id: string
  medicineName: string
  quantity: number
  status: string
  radiusKm: number
  notes: string | null
  createdAt: string
  expiresAt: string | null
  prescriptionId?: string | null
  patient?: { user?: { name: string } } | null
  responses?: PharmacyResponse[]
}

type Filter = 'all' | 'open' | 'responded'

export function PhRequests() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [requests, setRequests] = React.useState<MedicineRequest[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState<Filter>('all')
  const { isPro } = useUiMode()
  const [proQuery, setProQuery] = React.useState('')
  const [proStatus, setProStatus] = React.useState('all')
  const [proSort, setProSort] = React.useState<ProSort>('newest')


  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: MedicineRequest[] }>('/medicine-requests')
      setRequests(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Live updates
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:request-new', handler)
    window.addEventListener('swasth:request-response', handler)
    return () => {
      window.removeEventListener('swasth:request-new', handler)
      window.removeEventListener('swasth:request-response', handler)
    }
  }, [load])

  const baseFiltered = requests.filter((r) => {
    if (filter === 'open') return r.status === 'OPEN'
    if (filter === 'responded') return r.status === 'RESPONDED' || (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
    return true
  })
  const filtered = isPro
    ? applyProFilter(baseFiltered, { query: proQuery, status: proStatus, sort: proSort,
        text: (r) => `${r.medicineName} ${r.patient?.user?.name ?? ''} ${r.notes ?? ''}`,
        statusOf: (r) => r.status, dateOf: (r) => r.createdAt, nameOf: (r) => r.medicineName })
    : baseFiltered

  return (
    <div className={isPro ? 'pro-dense space-y-3 pb-4' : 'space-y-4 pb-4'}>
<WorkVerdict
        eyebrow={t('phdash.requests')}
        value={requests.filter((r) => r.status === 'OPEN').length}
        sentence="request इंतज़ार में हैं"
        sub={`${requests.length} कुल request · patient broadcast और आपके जवाब, live update के साथ`}
        hisaab={`आज का हिसाब — जवाब दिए ${requests.filter((r) => r.status === 'RESPONDED' || (r.responses || []).some((x) => x.pharmacyId === pharmacyId)).length} · बाकी ${requests.filter((r) => r.status === 'OPEN').length}`}
        action={<Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span></Button>}
      />

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="open">Open</TabsTrigger>
          <TabsTrigger value="responded">Responded</TabsTrigger>
        </TabsList>
      </Tabs>
      {isPro && <ProToolbar query={proQuery} onQuery={setProQuery} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(requests, (r) => r.status)} sort={proSort} onSort={setProSort}
        count={filtered.length} total={requests.length} placeholder="Search medicine / patient…  ( / )" />}
      {isPro && <ProBarChart title="Requests by status" data={countBy(requests, (r) => r.status)} />}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No requests to show"
          message="Patient medicine broadcasts will appear here. You'll see new requests live."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => {
            const respCount = (r.responses || []).length
            const alreadyResponded = (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
            return (
              <Card
                key={r.id}
                role="button"
                tabIndex={0}
                onClick={() => setView('ph-request-detail', { id: r.id })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-request-detail', { id: r.id })}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        {r.medicineName}
                        {r.prescriptionId && (
                          <FileText className="h-3.5 w-3.5 text-destructive" aria-label="Prescription attached" />
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <User className="h-3 w-3" />
                        {r.patient?.user?.name || 'Patient'} • Qty: {r.quantity}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" /> {new Date(r.createdAt).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="h-3 w-3" /> {r.radiusKm} km radius
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <MessageCircle className="h-3 w-3" /> {respCount} response{respCount !== 1 ? 's' : ''}
                    </span>
                  </div>

                  {r.notes && (
                    <div className="text-xs text-muted-foreground bg-muted/30 rounded-md px-2.5 py-1.5 line-clamp-2">
                      {r.notes}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-border/40">
                    {alreadyResponded ? (
                      <span className="text-xs text-success inline-flex items-center gap-1 font-medium">
                        <CheckCircleSmall /> {t('phdash.responded')}
                      </span>
                    ) : (
                      <span className="text-xs text-warning inline-flex items-center gap-1 font-medium">
                        <Megaphone className="h-3 w-3" /> Pending response
                      </span>
                    )}
                    {!alreadyResponded && (
                      <Button
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          setView('ph-request-detail', { id: r.id })
                        }}
                      >
                        {t('phdash.respond')}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

function CheckCircleSmall() {
  return <span className="h-2.5 w-2.5 rounded-full bg-secondary inline-block" aria-hidden="true" />
}
