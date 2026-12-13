'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Pill, RefreshCw, ShoppingCart, Pause, Play, Clock, Loader2 } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'

// Patient refills view (product-60d). INTEGRATION (coordinator): add view
// key 'refills' to ViewKey in src/store/app-store.ts + case in
// patient/views.tsx rendering <RefillsView /> (+ nav entry if desired).
// Strings are Hindi-first literals pending i18n keys (worker B):
// refill.title, refill.subtitle, refill.reorder, refill.dueOn, refill.dueNow,
// refill.pause, refill.resume, refill.snooze, refill.empty, refill.daysSupply.

interface Refill {
  id: string
  medicineName: string
  quantity: number
  daysSupply: number
  nextDueAt: string
  status: string
  reminderDue: boolean
  snoozedUntil: string | null
  pharmacy: { id: string; name: string; city: string | null } | null
}

export function RefillsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [items, setItems] = React.useState<Refill[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Refill[] }>('/refills')
      setItems(data.items || [])
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const reorder = async (refill: Refill) => {
    setBusyId(refill.id)
    try {
      const data = await api.post<any>(`/refills/${refill.id}/reorder`, {})
      if (data.broadcast?.targetCount > 0) {
        toast.success(`${data.broadcast.targetCount} नज़दीकी फार्मेसी को रिक्वेस्ट भेज दी गई`)
        setView('request-detail', { id: data.request.id })
      } else {
        toast.error('आस-पास कोई सत्यापित फार्मेसी नहीं मिली')
      }
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  const patch = async (refill: Refill, body: Record<string, unknown>, message: string) => {
    setBusyId(refill.id)
    try {
      await api.patch(`/refills/${refill.id}`, body)
      toast.success(message)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Pill className="h-5 w-5 text-primary" />
            मेरी नियमित दवाइयाँ (Refills)
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            रोज़ चलने वाली दवाई खत्म होने से पहले हम याद दिलाएंगे — एक टैप में फिर से मंगाएं।
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('pat.refresh')}</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={Pill}
          title="अभी कोई नियमित दवाई नहीं है"
          message="जब आपकी नियमित दवाई डिलीवर होगी, वह यहाँ अपने-आप जुड़ जाएगी।"
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((r) => {
            const due = new Date(r.nextDueAt)
            const overdue = due.getTime() < Date.now()
            return (
              <Card key={r.id} className={r.reminderDue ? 'border-primary/60' : ''}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-sm">{r.medicineName}</div>
                    {r.status === 'PAUSED' ? (
                      <Badge variant="outline" className="text-[13px]">रुका हुआ</Badge>
                    ) : r.reminderDue ? (
                      <Badge className="text-[13px]">{overdue ? 'दवाई खत्म हो गई होगी' : 'फिर से मंगाने का समय'}</Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <div>मात्रा: {r.quantity} • {r.daysSupply} दिन की दवाई</div>
                    <div className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      अगली दवाई चाहिए: {due.toLocaleDateString()}
                    </div>
                    {r.pharmacy && <div>पिछली फार्मेसी: {r.pharmacy.name}</div>}
                    {r.snoozedUntil && new Date(r.snoozedUntil).getTime() > Date.now() && (
                      <div>याद दिलाना {new Date(r.snoozedUntil).toLocaleDateString()} तक रुका है</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <Button size="sm" disabled={busyId === r.id} onClick={() => reorder(r)}>
                      {busyId === r.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <ShoppingCart className="h-3.5 w-3.5" />}
                      फिर से मंगाएं
                    </Button>
                    {r.status === 'ACTIVE' ? (
                      <>
                        <Button
                          size="sm" variant="outline" disabled={busyId === r.id}
                          onClick={() => patch(r, { snoozeDays: 7 }, '7 दिन बाद याद दिलाएंगे')}
                        >
                          7 दिन बाद याद दिलाएं
                        </Button>
                        <Button
                          size="sm" variant="ghost" disabled={busyId === r.id}
                          onClick={() => patch(r, { status: 'PAUSED' }, 'रिमाइंडर रोक दिया गया')}
                          aria-label="Pause reminders"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm" variant="outline" disabled={busyId === r.id}
                        onClick={() => patch(r, { status: 'ACTIVE' }, 'रिमाइंडर फिर चालू हो गया')}
                      >
                        <Play className="h-3.5 w-3.5" /> फिर चालू करें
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
