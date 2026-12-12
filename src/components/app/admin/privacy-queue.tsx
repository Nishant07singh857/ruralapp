'use client'

// Minimal admin privacy queue (90-day partition D): erasure requests,
// grievances, low-confidence AI review items. Rendered inside AdminAudit.
import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

interface Queue {
  erasure: any[]; grievance: any[]; aiReview: any[]
  schemaPending: { erasure: boolean; grievance: boolean; aiReview: boolean }
}

export function AdminPrivacyQueue() {
  const [queue, setQueue] = React.useState<Queue | null>(null)
  const load = React.useCallback(async () => {
    try { setQueue(await api.get<Queue>('/admin/privacy')) } catch { setQueue(null) }
  }, [])
  React.useEffect(() => { load() }, [load])

  const act = async (kind: string, id: string, action: string) => {
    try {
      // api-client has no patch helper in all builds; use post-style fetch via api.get fallback is wrong — use direct fetch.
      const res = await fetch('/api/v1/admin/privacy', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, id, action }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error?.message || 'Action failed')
      toast.success(`${kind}: ${action}`)
      await load()
    } catch (e: any) { toast.error(e.message) }
  }

  if (!queue) return null
  const section = (title: string, pending: boolean, rows: React.ReactNode) => (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title} {pending && <Badge variant="secondary">schema pending</Badge>}</h3>
      {rows}
    </div>
  )
  const empty = <p className="text-xs text-muted-foreground">Nothing waiting.</p>

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <h2 className="text-base font-semibold">Privacy queue (DPDP + AI review)</h2>
        {section('Erasure requests', queue.schemaPending.erasure,
          queue.erasure.length === 0 ? empty : queue.erasure.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>Patient {r.patientId}</span><Badge variant="secondary">{r.status}</Badge>
              <span className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</span>
              {r.status === 'PENDING' && <Button size="sm" variant="outline" onClick={() => act('erasure', r.id, 'UNDER_REVIEW')}>Review</Button>}
              {r.status !== 'APPROVED' && <Button size="sm" onClick={() => act('erasure', r.id, 'APPROVED')}>Approve</Button>}
              {r.status === 'APPROVED' && <Button size="sm" variant="destructive" onClick={() => act('erasure', r.id, 'EXECUTE')}>Execute erasure</Button>}
              <Button size="sm" variant="outline" onClick={() => act('erasure', r.id, 'REJECTED')}>Reject</Button>
            </div>
          )))}
        {section('Grievances', queue.schemaPending.grievance,
          queue.grievance.length === 0 ? empty : queue.grievance.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{g.subject}</span><Badge variant="secondary">{g.status}</Badge>
              <span className="text-xs text-muted-foreground">resolve by {new Date(g.resolveBy).toLocaleDateString()}</span>
              {g.status === 'OPEN' && <Button size="sm" variant="outline" onClick={() => act('grievance', g.id, 'ACKNOWLEDGED')}>Acknowledge</Button>}
              <Button size="sm" onClick={() => act('grievance', g.id, 'RESOLVED')}>Resolve</Button>
            </div>
          )))}
        {section('AI low-confidence review', queue.schemaPending.aiReview,
          queue.aiReview.length === 0 ? empty : queue.aiReview.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{r.feature}: {r.summary}</span>
              <Badge variant="secondary">{Math.round(r.confidence * 100)}%</Badge>
              <Button size="sm" onClick={() => act('ai-review', r.id, 'ACCEPTED')}>Accept</Button>
              <Button size="sm" variant="outline" onClick={() => act('ai-review', r.id, 'DISMISSED')}>Dismiss</Button>
            </div>
          )))}
      </CardContent>
    </Card>
  )
}
