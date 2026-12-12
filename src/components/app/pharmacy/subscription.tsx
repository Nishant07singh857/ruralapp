'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  RadioGroup, RadioGroupItem,
} from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import {
  CheckCircle2, Loader2, CreditCard, Sparkles, Package, Brain, BarChart3, Users, FileText, Headphones, XCircle, ShoppingBag,
} from 'lucide-react'
import {
  LoadingState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface Subscription {
  id: string
  plan: string
  status: string
  paymentCycle: string
  amount: number
  startedAt: string
  expiresAt: string | null
  autoRenew: boolean
}

interface PlansData {
  current: Subscription | null
  history: Subscription[]
  plans: Record<string, { monthly: number; yearly: number; features: string[] }>
}

const FREE_FEATURES = [
  { icon: Package, label: 'Basic inventory' },
  { icon: ShoppingBag, label: 'Basic orders' },
  { icon: Headphones, label: 'Standard support' },
]

const PRO_FEATURES = [
  { icon: Package, label: 'Advanced inventory' },
  { icon: BarChart3, label: 'Analytics dashboard' },
  { icon: Brain, label: 'Demand prediction (AI)' },
  { icon: Users, label: 'CRM (customer history)' },
  { icon: FileText, label: 'Reports & exports' },
  { icon: Headphones, label: 'Priority support' },
]

export function PhSubscriptionView() {
  const t = useT()
  const [data, setData] = React.useState<PlansData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [cycle, setCycle] = React.useState<'MONTHLY' | 'YEARLY'>('MONTHLY')
  const [subscribing, setSubscribing] = React.useState(false)
  const [cancelling, setCancelling] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await api.get<PlansData>('/subscriptions')
      setData(d)
      // Default cycle matches current subscription if any, else MONTHLY
      if (d.current) setCycle(d.current.paymentCycle as any)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const subscribe = async () => {
    setSubscribing(true)
    try {
      await api.post('/subscriptions', { plan: 'PHARMACY_PRO', paymentCycle: cycle })
      toast.info(t('sub.paymentPending'))
      load()
    } catch (e: any) {
      toast.error(e?.message || 'Subscribe failed')
    } finally {
      setSubscribing(false)
    }
  }

  const cancel = async () => {
    if (!data?.current) return
    setCancelling(true)
    try {
      await api.patch(`/subscriptions/${data.current.id}`, { action: 'cancel' })
      toast.success(t('sub.cancelled', { date: data.current.expiresAt ? new Date(data.current.expiresAt).toLocaleDateString() : 'end of cycle' }))
      load()
    } catch (e: any) {
      toast.error(e?.message || 'Cancel failed')
    } finally {
      setCancelling(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error || !data) return <ErrorState message={error || 'No data'} onRetry={load} />

  const current = data.current
  const plans = data.plans
  const pharmacyPro = plans['PHARMACY_PRO']
  const isPro = current?.plan === 'PHARMACY_PRO' && (current?.status === 'ACTIVE' || current?.status === 'CANCELLED')

  const price = cycle === 'YEARLY' ? pharmacyPro.yearly : pharmacyPro.monthly

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-primary" />
          {t('sub.title')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">{t('sub.subtitle')}</p>
      </div>

      {/* Current plan card */}
      <Card className={isPro ? 'border-emerald-200/60 bg-emerald-50/40' : ''}>
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground">{t('sub.current')}</div>
              <div className="text-lg font-semibold mt-0.5 flex items-center gap-2">
                {isPro ? (
                  <>
                    <Sparkles className="h-4 w-4 text-primary" />
                    {t('sub.pharmacyPro')}
                  </>
                ) : (
                  <>
                    <Package className="h-4 w-4 text-muted-foreground" />
                    {t('sub.free')}
                  </>
                )}
              </div>
              {isPro && current && (
                <div className="text-xs text-muted-foreground mt-1">
                  {t('sub.paymentCycle')}: {current.paymentCycle === 'YEARLY' ? t('sub.yearly') : t('sub.monthly')} · <Currency amount={current.amount} /> · {t(`sub.status.${current.status}`)}
                </div>
              )}
            </div>
            {current && (
              <Badge variant={current.status === 'ACTIVE' ? 'default' : 'secondary'}>
                {t(`sub.status.${current.status}`)}
              </Badge>
            )}
          </div>

          {isPro && current && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-md bg-muted/40 px-3 py-2">
                <div className="text-muted-foreground">{t('sub.startedAt').replace('Started on ', '')}</div>
                <div className="font-medium">{new Date(current.startedAt).toLocaleDateString()}</div>
              </div>
              <div className="rounded-md bg-muted/40 px-3 py-2">
                <div className="text-muted-foreground">{t('sub.expiresAt').replace('Renews on ', '')}</div>
                <div className="font-medium">
                  {current.expiresAt ? new Date(current.expiresAt).toLocaleDateString() : '—'}
                </div>
              </div>
            </div>
          )}

          {isPro && current?.status === 'ACTIVE' && (
            <Button variant="outline" size="sm" onClick={cancel} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
              {t('sub.cancel')}
            </Button>
          )}
          {isPro && current?.status === 'CANCELLED' && (
            <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
              Subscription cancelled — your access continues until{' '}
              <strong>{current.expiresAt ? new Date(current.expiresAt).toLocaleDateString() : 'end of cycle'}</strong>.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Plan comparison */}
      <div>
        <h2 className="text-base font-semibold mb-3">{t('sub.comparison')}</h2>
        <div className="grid md:grid-cols-2 gap-4">
          {/* Free plan */}
          <Card className={isPro ? 'opacity-70' : 'border-emerald-200/60'}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Package className="h-4 w-4 text-muted-foreground" />
                {t('sub.free')}
              </CardTitle>
              <CardDescription>
                {formatINR(0)} {t('sub.perMonth')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {FREE_FEATURES.map((f, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <f.icon className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span>{f.label}</span>
                </div>
              ))}
              {!isPro && (
                <div className="pt-2 text-xs text-emerald-700 inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Your current plan
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pharmacy Pro plan */}
          <Card className={isPro ? 'border-emerald-200/60' : 'border-primary/30 bg-primary/5'}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                {t('sub.pharmacyPro')}
              </CardTitle>
              <CardDescription>
                <Currency amount={pharmacyPro.monthly} /> {t('sub.perMonth')} · <Currency amount={pharmacyPro.yearly} /> {t('sub.perYear')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Cycle picker */}
              {!isPro && (
                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 block">{t('sub.changeCycle')}</Label>
                  <RadioGroup
                    value={cycle}
                    onValueChange={(v) => setCycle(v as any)}
                    className="grid grid-cols-2 gap-2"
                  >
                    <Label htmlFor="cycle-monthly" className="flex items-center gap-2 rounded-md border border-border/60 p-2 cursor-pointer hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5 text-sm">
                      <RadioGroupItem id="cycle-monthly" value="MONTHLY" />
                      <div>
                        <div className="font-medium">{t('sub.monthly')}</div>
                        <div className="text-[11px] text-muted-foreground"><Currency amount={pharmacyPro.monthly} />{t('sub.perMonth')}</div>
                      </div>
                    </Label>
                    <Label htmlFor="cycle-yearly" className="flex items-center gap-2 rounded-md border border-border/60 p-2 cursor-pointer hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5 text-sm">
                      <RadioGroupItem id="cycle-yearly" value="YEARLY" />
                      <div>
                        <div className="font-medium">{t('sub.yearly')}</div>
                        <div className="text-[11px] text-muted-foreground">
                          <Currency amount={pharmacyPro.yearly} />{t('sub.perYear')}
                          <span className="ml-1 text-emerald-700">Save {formatINR(pharmacyPro.monthly * 12 - pharmacyPro.yearly)}</span>
                        </div>
                      </div>
                    </Label>
                  </RadioGroup>
                </div>
              )}

              {/* Features */}
              <div className="space-y-2">
                {PRO_FEATURES.map((f, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <f.icon className="h-4 w-4 text-primary shrink-0" />
                    <span>{f.label}</span>
                  </div>
                ))}
              </div>

              {!isPro && (
                <Button className="w-full" onClick={subscribe} disabled={subscribing}>
                  {subscribing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CreditCard className="h-4 w-4 mr-2" />}
                  {t('sub.subscribe')} — <Currency amount={price} />
                </Button>
              )}
              {!isPro && (
                <p className="text-[11px] text-muted-foreground text-center">
                  {t('sub.paymentPending')}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
