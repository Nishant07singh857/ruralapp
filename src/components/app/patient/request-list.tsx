'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useMedicineRequests } from '@/lib/query/hooks'
import { useRealtimeRequests } from '@/components/app/realtime-provider'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, Megaphone, RefreshCw, MapPin, Clock, MessageCircle, ChevronRight, Pill } from 'lucide-react'
import { StatusBadge } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import {
  EmptyState as DesignEmptyState, ErrorState as DesignErrorState, LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'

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
  const requestsQuery = useMedicineRequests<{ items: MedicineRequest[] }>()
  const requests = requestsQuery.data?.items || []
  const loading = requestsQuery.isLoading
  const error = requestsQuery.error ? (requestsQuery.error as Error).message : null
  const { refetch } = requestsQuery
  const load = React.useCallback(() => { refetch() }, [refetch])

  React.useEffect(() => { if (error) toast.error(error) }, [error])

  // Live update on realtime events
  const onRtUpdate = React.useCallback(() => {
    load()
  }, [load])
  useRealtimeRequests(onRtUpdate)

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>{t('pat2.request.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-3xl font-medium leading-[1.2] tracking-tight text-sw-forest sm:text-4xl">{t('pat2.request.listTitle')} <span className="text-sw-olive">{t('pat2.request.listAccent')}</span></h1>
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

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : requests.length === 0 ? (
        <DesignEmptyState
          icon={<Megaphone />}
          title={t('pat.noRequests')}
          description={t('pat.noRequestsMsg')}
          action={<ArrowButton onClick={() => setView('request-create')}>{t('req.create')}</ArrowButton>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {requests.map((r) => {
            const respCount = (r.responses || []).length
            return (
              <Card
                key={r.id}
                role="button"
                tabIndex={0}
                onClick={() => setView('request-detail', { id: r.id })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('request-detail', { id: r.id })}
                className="cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 transition-[color,background-color,border-color,transform] hover:bg-sw-sage motion-safe:active:scale-[0.99]"
              >
                <CardContent className="space-y-4 p-5 sm:p-6">
                  <div className="flex items-start gap-4">
                    <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-[20px] bg-[linear-gradient(150deg,var(--sw-mint),var(--sw-sage))] text-sw-forest"><Pill className="h-8 w-8" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-lg font-semibold text-sw-ink">{r.medicineName}</div>
                      <div className="mt-1 text-sm text-sw-muted">{t('cart.qty')}: {r.quantity}</div>
                      <div className="mt-2.5">
                        <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                      </div>
                    </div>
                    <ChevronRight className="mt-2 h-6 w-6 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-4 w-4" aria-hidden /> {new Date(r.createdAt).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4" aria-hidden /> {t('pat2.request.radius', { km: r.radiusKm })}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 ${respCount > 0 ? 'rounded-full bg-sw-lime px-3 py-1 font-semibold text-sw-forest' : ''}`}>
                      <MessageCircle className="h-4 w-4" aria-hidden /> {t('pat2.request.responsesCount', { count: respCount })}
                    </span>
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
