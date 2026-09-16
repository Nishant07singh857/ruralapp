'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useRealtimeRequests } from '@/components/app/realtime-provider'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, Megaphone, RefreshCw, MapPin, Clock, MessageCircle, ChevronRight } from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge,
} from '@/components/app/common/states'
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
  const [requests, setRequests] = React.useState<MedicineRequest[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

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

  // Live update on realtime events
  const onRtUpdate = React.useCallback(() => {
    load()
  }, [load])
  useRealtimeRequests(onRtUpdate)

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-primary" />
            Medicine Requests
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Broadcasts to verified pharmacies. Updates live when pharmacies respond.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <Button size="sm" onClick={() => setView('request-create')}>
            <Plus className="h-4 w-4" />
            New request
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No requests yet"
          message="Broadcast a medicine you can't find. Pharmacies respond with availability and price."
          actionLabel={t('req.create')}
          onAction={() => setView('request-create')}
        />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => {
            const respCount = (r.responses || []).length
            return (
              <Card
                key={r.id}
                role="button"
                tabIndex={0}
                onClick={() => setView('request-detail', { id: r.id })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('request-detail', { id: r.id })}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{r.medicineName}</div>
                      <div className="text-xs text-muted-foreground">Qty: {r.quantity}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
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
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
