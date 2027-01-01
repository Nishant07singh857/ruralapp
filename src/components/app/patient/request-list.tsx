'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useMedicineRequests } from '@/lib/query/hooks'
import { useRealtimeRequests } from '@/components/app/realtime-provider'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, RefreshCw, MapPin, Clock, MessageCircle, ChevronRight, Pill } from 'lucide-react'
import { StatusBadge } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, fmtDateTime, statusLabel, ListSearch, SortSelect, Segmented, tOr, ShowMore, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface PharmacyResponse {
  id: string
  status: string
  pharmacy: { name: string }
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
  responses: PharmacyResponse[]
}

export function RequestList() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [search, setSearch] = React.useState('')
  const [filter, setFilter] = React.useState<'all' | 'open' | 'done'>('all')
  const [sort, setSort] = React.useState('newest')
  const visible = useVisibleCount(12, `${search}|${filter}|${sort}`)
  const requestsQuery = useMedicineRequests<{ items: MedicineRequest[] }>()
  const requests = requestsQuery.data?.items || []
  const loading = requestsQuery.isLoading
  const error = requestsQuery.error ? friendlyError(requestsQuery.error) : null
  const { refetch } = requestsQuery
  const load = React.useCallback(() => { refetch() }, [refetch])


  // Live update on realtime events
  const onRtUpdate = React.useCallback(() => {
    load()
  }, [load])
  useRealtimeRequests(onRtUpdate)

  const OPEN = ['OPEN', 'RESPONDED']
  const filtered = requests
    .filter((r) => {
      if (filter === 'open' && !OPEN.includes(r.status)) return false
      if (filter === 'done' && OPEN.includes(r.status)) return false
      const q = search.trim().toLowerCase()
      return !q || `${r.medicineName || ''} ${r.notes || ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'responses'
      ? (b.responses?.length || 0) - (a.responses?.length || 0)
      : sort === 'oldest'
        ? String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
        : String(b.createdAt || '').localeCompare(String(a.createdAt || '')))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>{t('pat2.request.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">{t('pat2.request.listTitle')} <span className="text-sw-olive">{t('pat2.request.listAccent')}</span></h1>
          <p className="mt-2 text-base text-sw-muted">{t('pat.requestsSub')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-5 w-5" aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <ArrowButton size="sm" onClick={() => setView('request-create')}>
            <span className="inline-flex items-center gap-2">
              <Plus className="h-5 w-5" aria-hidden />{t('pat.newRequest')}
            </span>
          </ArrowButton>
        </div>
      </div>

      {requests.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ListSearch value={search} onChange={setSearch}
              placeholder={tOr(t, 'pat2.request.search', 'Search medicine requests')}
              label={tOr(t, 'pat2.request.search', 'Search medicine requests')} />
            <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
              options={[
                { value: 'newest', label: tOr(t, 'pat2.common.sortNewest', 'Newest first') },
                { value: 'oldest', label: tOr(t, 'pat2.common.sortOldest', 'Oldest first') },
                { value: 'responses', label: tOr(t, 'pat2.request.sortResponses', 'Most responses') },
              ]} />
          </div>
          <Segmented
            options={[
              { value: 'all', label: t('pat2.orders.all'), badge: requests.length || undefined },
              { value: 'open', label: t('req.status.OPEN'), badge: requests.filter((r) => OPEN.includes(r.status)).length || undefined },
              { value: 'done', label: t('pat.completed'), badge: requests.filter((r) => !OPEN.includes(r.status)).length || undefined },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as typeof filter)}
          />
        </>
      ) : null}
      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 && requests.length > 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setSearch(''); setFilter('all') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
      ) : requests.length === 0 ? (
        <EmptyArt kind="search"
         
          title={t('pat.noRequests')}
          sub={t('pat.noRequestsMsg')}
          action={<ArrowButton onClick={() => setView('request-create')}>{t('req.create')}</ArrowButton>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.slice(0, visible.count).map((r) => {
            const respCount = (r.responses || []).length
            return (
              <Card
                key={r.id}
                className="p-card p-rise relative transition-[color,background-color,border-color,transform] hover:bg-sw-sage motion-safe:active:scale-[0.99]"
              >
                <CardContent className="space-y-4 p-5 sm:p-6">
                  <div className="flex items-start gap-4">
                    <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-card bg-sw-mint text-sw-forest"><Pill className="h-8 w-8" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-lg font-semibold text-sw-ink"><button type="button" onClick={() => setView('request-detail', { id: r.id })} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">{r.medicineName}</button></div>
                      <div className="mt-1 text-sm text-sw-muted">{t('cart.qty')}: {r.quantity}</div>
                      <div className="mt-2.5">
                        <StatusBadge status={r.status} label={statusLabel(t, 'req.status', r.status)} />
                      </div>
                    </div>
                    <ChevronRight className="mt-2 h-6 w-6 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-4 w-4" aria-hidden /> {fmtDateTime(r.createdAt)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4" aria-hidden /> {r.radiusKm >= 10000 ? t('parchi.radiusIndia') : t('pat2.request.radius', { km: Math.max(50, r.radiusKm) })}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 ${respCount > 0 ? 'rounded-full bg-sw-lime px-3 py-1 font-semibold text-sw-forest' : ''}`}>
                      <MessageCircle className="h-4 w-4" aria-hidden /> {t.plural('pat2.request.responsesCount', respCount)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      {!loading && !error ? (
        <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
          onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
          countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />
      ) : null}
    </div>
  )
}
