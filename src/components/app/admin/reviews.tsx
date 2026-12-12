'use client'

// Admin review moderation queue (90-day, partition C): pending
// (abuse-flagged) verified reviews first, approve/hide/reject actions
// hitting PATCH /api/v1/admin/reviews/[id].

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Star, RefreshCw, CheckCircle2, EyeOff, Ban, ShieldAlert } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'

interface AdminReview {
  id: string
  rating: number
  title: string | null
  comment: string | null
  targetType: string
  targetId: string
  orderId: string | null
  hidden: boolean
  verified?: boolean
  moderationStatus?: string
  flags?: string[]
  createdAt: string
  user: { name: string; email: string } | null
}

const FILTERS = [
  { key: 'PENDING_REVIEW', label: 'Pending queue' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'HIDDEN', label: 'Hidden' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: '', label: 'All' },
] as const

export function AdminReviews() {
  const [filter, setFilter] = React.useState<string>('PENDING_REVIEW')
  const [items, setItems] = React.useState<AdminReview[]>([])
  const [pendingCount, setPendingCount] = React.useState<number | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const qs = filter ? `?moderationStatus=${filter}` : ''
      const data = await api.get<{ items: AdminReview[]; pendingCount: number | null }>(`/admin/reviews${qs}`)
      setItems(data.items || [])
      setPendingCount(data.pendingCount)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [filter])

  React.useEffect(() => {
    load()
  }, [load])

  const act = async (id: string, action: 'APPROVE' | 'HIDE' | 'REJECT') => {
    setBusyId(id)
    try {
      await api.patch(`/admin/reviews/${id}`, { action })
      toast.success(`Review ${action.toLowerCase()}d`)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Star className="h-5 w-5 text-[#D9A441]" /> Reviews moderation
            {pendingCount != null && pendingCount > 0 && (
              <Badge variant="outline" className="text-warning bg-secondary border-border">
                {pendingCount} pending
              </Badge>
            )}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Verified reviews flagged by abuse screening wait here. Approved reviews count toward ratings.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f.key || 'all'}
            size="sm"
            className="min-h-11"
            variant={filter === f.key ? 'default' : 'outline'}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
      </div>

      {loading ? (
        <LoadingState message="Loading reviews…" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="Nothing here" message="No reviews in this state." />
      ) : (
        <div className="space-y-3">
          {items.map((r) => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-3.5 w-3.5 ${n <= r.rating ? 'fill-[#D9A441] text-[#D9A441]' : 'text-muted-foreground/30'}`}
                      />
                    ))}
                  </span>
                  <Badge variant="outline" className="text-[13px]">{r.targetType}</Badge>
                  {r.verified && (
                    <Badge variant="outline" className="text-[13px] text-success bg-secondary border-border">
                      Verified
                    </Badge>
                  )}
                  {(r.flags || []).map((flag) => (
                    <Badge key={flag} variant="outline" className="text-[13px] text-destructive bg-destructive/10 border-destructive/40">
                      <ShieldAlert className="h-3 w-3 mr-1" /> {flag}
                    </Badge>
                  ))}
                  <span className="text-xs font-normal text-muted-foreground">
                    {r.user?.name || 'Patient'} · {new Date(r.createdAt).toLocaleString()}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.title && <div className="font-medium text-sm">{r.title}</div>}
                {r.comment && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{r.comment}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="min-h-11" disabled={busyId === r.id} onClick={() => act(r.id, 'APPROVE')}>
                    <CheckCircle2 className="h-4 w-4" /> Approve
                  </Button>
                  <Button size="sm" variant="outline" className="min-h-11" disabled={busyId === r.id} onClick={() => act(r.id, 'HIDE')}>
                    <EyeOff className="h-4 w-4" /> Hide
                  </Button>
                  <Button size="sm" variant="destructive" className="min-h-11" disabled={busyId === r.id} onClick={() => act(r.id, 'REJECT')}>
                    <Ban className="h-4 w-4" /> Reject
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
