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
    <div className={isPro ? 'pro-dense space-y-4 pb-6 text-sw-ink' : 'space-y-6 pb-6 text-sw-ink'}>
<WorkVerdict
        eyebrow={t('phdash.requests')}
        value={requests.filter((r) => r.status === 'OPEN').length}
        sentence={t('pro3.pharm.requestsWaiting')}
        sub={t('pro3.pharm.requestsSub', { n: requests.length })}
        hisaab={t('pro3.pharm.requestsHisaab', { done: requests.filter((r) => r.status === 'RESPONDED' || (r.responses || []).some((x) => x.pharmacyId === pharmacyId)).length, left: requests.filter((r) => r.status === 'OPEN').length })}
        action={<Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span></Button>}
      />

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList className="flex h-auto w-full flex-wrap gap-1 overflow-visible rounded-[1.75rem] border border-sw-hairline bg-sw-card p-1.5 min-[600px]:rounded-full">
          <TabsTrigger value="all" className="min-h-12 flex-1 rounded-full px-4 text-base font-semibold tabular-nums data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream">{t('pro3.pharm.filterAll')} · {requests.length}</TabsTrigger>
          <TabsTrigger value="open" className="min-h-12 flex-1 rounded-full px-4 text-base font-semibold tabular-nums data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream">{t('pro3.pharm.filterOpen')} · {requests.filter((r) => r.status === 'OPEN').length}</TabsTrigger>
          <TabsTrigger value="responded" className="min-h-12 flex-1 rounded-full px-4 text-base font-semibold tabular-nums data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream">{t('pro3.pharm.filterResponded')} · {requests.filter((r) => r.status === 'RESPONDED' || (r.responses || []).some((x) => x.pharmacyId === pharmacyId)).length}</TabsTrigger>
        </TabsList>
      </Tabs>
      {isPro && <ProToolbar query={proQuery} onQuery={setProQuery} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(requests, (r) => r.status)} sort={proSort} onSort={setProSort}
        count={filtered.length} total={requests.length} placeholder={t('pro3.pharm.searchRequestPlaceholder')} />}
      {isPro && <ProBarChart title={t('pro3.pharm.requestsByStatus')} data={countBy(requests, (r) => r.status)} />}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title={t('pro3.pharm.noRequests')}
          message={t('pro3.pharm.noRequestsHint')}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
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
                className="pressable cursor-pointer rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none transition-colors hover:border-sw-olive/50 hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 truncate text-lg font-semibold text-sw-forest">
                        {r.medicineName}
                        {r.prescriptionId && (
                          <FileText className="h-4 w-4 text-destructive" aria-label={t('pro3.pharm.rxAttached')} />
                        )}
                      </div>
                      <div className="text-[13px] text-sw-muted flex items-center gap-1 mt-0.5">
                        <User className="h-4 w-4 shrink-0" aria-hidden />
                        {r.patient?.user?.name || t('pro3.pharm.patient')} • {t('pro3.pharm.qtyLabel', { n: r.quantity })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                      <ChevronRight className="h-5 w-5 shrink-0 text-sw-olive rtl:-scale-x-100" aria-hidden />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-sw-muted">
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-4 w-4 shrink-0" aria-hidden /> {new Date(r.createdAt).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="h-4 w-4" aria-hidden /> {t('pro3.pharm.radiusKm', { n: r.radiusKm })}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <MessageCircle className="h-4 w-4" aria-hidden /> {t('pro3.pharm.responseCount', { n: respCount })}
                    </span>
                  </div>

                  {r.notes && (
                    <div className="line-clamp-2 rounded-[1rem] bg-sw-sage px-4 py-3 text-base text-sw-muted">
                      {r.notes}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sw-hairline pt-3">
                    {alreadyResponded ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-3 py-1.5 text-base font-semibold text-sw-forest">
                        <CheckCircleSmall /> {t('phdash.responded')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-lime px-3 py-1.5 text-base font-semibold text-sw-forest">
                        <Megaphone className="h-4 w-4" aria-hidden /> {t('pro3.pharm.pendingResponse')}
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
  return <span className="inline-block h-2.5 w-2.5 rounded-full bg-sw-forest" aria-hidden="true" />
}
