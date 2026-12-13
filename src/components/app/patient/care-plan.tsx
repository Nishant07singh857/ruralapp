'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { HeartPulse, Pill, FlaskConical, Stethoscope, Check, Plus, Loader2, Lock } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'

// Patient care plan view (PATIENT_CARE). Wired to GET/POST/PATCH
// /api/v1/care-plans. 402 PLAN_UPGRADE_REQUIRED renders the upgrade card;
// subscribing tries the Razorpay mandate start (hosted shortUrl) and
// reports honestly when recurring billing is not configured.
// i18n keys: carePlan.* — listed in ~/workspace/ruralapp-90d-parts/B-care.md
// (coordinator merges into src/lib/i18n.ts; until then translate() falls
// back to the key, so keep keys stable).

interface CareItem {
  id: string
  type: 'REFILL' | 'LAB' | 'CONSULT' | 'MEDICATION' | 'OTHER'
  title: string
  intervalDays: number
  nextDueAt: string | null
  overdueDays: number
  reminderDue: boolean
  status: string
}

interface CarePlan {
  id: string
  title: string
  conditions: string[]
  status: string
  items: CareItem[]
  adherence: { expected: number; done: number; rate: number | null }
}

const TYPE_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  REFILL: Pill,
  MEDICATION: Pill,
  LAB: FlaskConical,
  CONSULT: Stethoscope,
  OTHER: HeartPulse,
}

export function CarePlanView() {
  const t = useT()
  const [plans, setPlans] = React.useState<CarePlan[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [upgrade, setUpgrade] = React.useState<{ monthlyPaise: number } | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [showCreate, setShowCreate] = React.useState(false)
  const [form, setForm] = React.useState({
    title: '', condition: 'DIABETES', itemTitle: '', itemType: 'REFILL', intervalDays: 30,
  })

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: CarePlan[] }>('/care-plans')
      setPlans(data.items || [])
      setUpgrade(null)
    } catch (e: any) {
      if (e?.status === 402 || e?.code === 'PLAN_UPGRADE_REQUIRED') {
        setUpgrade({ monthlyPaise: e?.raw?.error?.upgrade?.monthlyPaise ?? 9900 })
      } else {
        setError(e.message)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const subscribe = async () => {
    setBusy('subscribe')
    try {
      const data = await api.post<any>('/subscriptions/start', {
        plan: 'PATIENT_CARE', paymentCycle: 'MONTHLY',
      })
      if (data.shortUrl) {
        window.open(data.shortUrl, '_blank', 'noopener')
        toast.success(t('carePlan.subscribeOpened'))
      } else {
        toast.info(t('carePlan.paymentPending'))
      }
    } catch (e: any) {
      // Recurring billing not configured yet — say so, never fake success.
      toast.error(e?.status === 503 ? t('carePlan.billingNotConfigured') : e.message)
    } finally {
      setBusy(null)
    }
  }

  const create = async () => {
    if (!form.title.trim()) return
    setBusy('create')
    try {
      await api.post('/care-plans', {
        title: form.title.trim(),
        conditions: [form.condition],
        items: form.itemTitle.trim()
          ? [{ type: form.itemType, title: form.itemTitle.trim(), intervalDays: form.intervalDays }]
          : [],
      })
      setShowCreate(false)
      toast.success(t('carePlan.created'))
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const markDone = async (planId: string, item: CareItem) => {
    setBusy(item.id)
    try {
      await api.patch(`/care-plans/${planId}`, {
        completion: { itemId: item.id, status: 'DONE' },
      })
      toast.success(t('carePlan.markedDone'))
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  if (loading) return <LoadingState message={t('carePlan.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  if (upgrade) {
    return (
      <div className="mx-auto max-w-xl p-4">
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <Lock className="mx-auto h-8 w-8" />
            <h2 className="text-lg font-semibold">{t('carePlan.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('carePlan.upgradeBody')}</p>
            <p className="font-medium">
              {t('carePlan.pricePerMonth', { rupees: Math.round(upgrade.monthlyPaise / 100) })}
            </p>
            <Button onClick={subscribe} disabled={busy === 'subscribe'} className="w-full">
              {busy === 'subscribe' ? <Loader2 className="h-4 w-4 animate-spin" /> : t('carePlan.subscribe')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <HeartPulse className="h-5 w-5" /> {t('carePlan.title')}
        </h2>
        <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
          <Plus className="mr-1 h-4 w-4" /> {t('carePlan.newPlan')}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t('carePlan.subtitle')}</p>

      {showCreate && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <Input
              placeholder={t('carePlan.planTitlePlaceholder')}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                className="min-h-12 rounded-md border bg-background px-2 py-2 text-base"
                value={form.condition}
                onChange={(e) => setForm({ ...form, condition: e.target.value })}
                aria-label={t('carePlan.condition')}
              >
                {['DIABETES', 'HYPERTENSION', 'THYROID', 'ASTHMA', 'HEART_DISEASE', 'OTHER'].map((c) => (
                  <option key={c} value={c}>{t(`carePlan.condition.${c}`)}</option>
                ))}
              </select>
              <select
                className="min-h-12 rounded-md border bg-background px-2 py-2 text-base"
                value={form.itemType}
                onChange={(e) => setForm({ ...form, itemType: e.target.value })}
                aria-label={t('carePlan.itemType')}
              >
                {['REFILL', 'LAB', 'CONSULT'].map((c) => (
                  <option key={c} value={c}>{t(`carePlan.type.${c}`)}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-[1fr_110px] gap-2">
              <Input
                placeholder={t('carePlan.itemTitlePlaceholder')}
                value={form.itemTitle}
                onChange={(e) => setForm({ ...form, itemTitle: e.target.value })}
              />
              <Input
                type="number" min={1} max={365}
                value={form.intervalDays}
                onChange={(e) => setForm({ ...form, intervalDays: Number(e.target.value) || 30 })}
                aria-label={t('carePlan.everyDays')}
              />
            </div>
            <Button onClick={create} disabled={busy === 'create' || !form.title.trim()} className="w-full">
              {busy === 'create' ? <Loader2 className="h-4 w-4 animate-spin" /> : t('carePlan.create')}
            </Button>
          </CardContent>
        </Card>
      )}

      {plans.length === 0 && !showCreate ? (
        <EmptyState title={t('carePlan.empty')} message={t('carePlan.emptyBody')} />
      ) : (
        plans.map((plan) => (
          <Card key={plan.id}>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{plan.title}</h3>
                {plan.conditions.map((c) => (
                  <Badge key={c} variant="secondary">{t(`carePlan.condition.${c}`)}</Badge>
                ))}
                {plan.adherence.rate != null && (
                  <Badge variant="outline">
                    {t('carePlan.adherence', { percent: Math.round(plan.adherence.rate * 100) })}
                  </Badge>
                )}
              </div>
              {plan.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('carePlan.noItems')}</p>
              ) : (
                plan.items.map((item) => {
                  const Icon = TYPE_ICON[item.type] || HeartPulse
                  return (
                    <div key={item.id} className="flex items-center gap-3 rounded-md border p-3">
                      <Icon className="h-5 w-5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{item.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.overdueDays > 0
                            ? t('carePlan.overdueDays', { days: item.overdueDays })
                            : item.nextDueAt
                              ? t('carePlan.dueOn', {
                                  date: new Date(item.nextDueAt).toLocaleDateString('hi-IN'),
                                })
                              : t('carePlan.noNextDue')}
                          {' · '}{t('carePlan.everyDaysLabel', { days: item.intervalDays })}
                        </p>
                      </div>
                      {item.reminderDue && (
                        <Button size="sm" variant="outline" disabled={busy === item.id}
                          onClick={() => markDone(plan.id, item)}>
                          {busy === item.id
                            ? <Loader2 className="h-4 w-4 animate-spin" />
                            : <><Check className="mr-1 h-4 w-4" />{t('carePlan.done')}</>}
                        </Button>
                      )}
                    </div>
                  )
                })
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}
