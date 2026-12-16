'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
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
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'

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
  { icon: Package, label: 'pro3.pharm.featBasicInventory' },
  { icon: ShoppingBag, label: 'pro3.pharm.featBasicOrders' },
  { icon: Headphones, label: 'pro3.pharm.featStandardSupport' },
]

const PRO_FEATURES = [
  { icon: Package, label: 'pro3.pharm.featAdvancedInventory' },
  { icon: BarChart3, label: 'pro3.pharm.featAnalytics' },
  { icon: Brain, label: 'pro3.pharm.featDemandPrediction' },
  { icon: Users, label: 'pro3.pharm.featCrm' },
  { icon: FileText, label: 'pro3.pharm.featReports' },
  { icon: Headphones, label: 'pro3.pharm.featPrioritySupport' },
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
      toast.error(e?.message || t('pro3.pharm.subscribeFailed'))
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
      toast.error(e?.message || t('pro3.pharm.cancelFailed'))
    } finally {
      setCancelling(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error || !data) return <ErrorState message={error || t('pro3.pharm.noData')} onRetry={load} />

  const current = data.current
  const plans = data.plans
  const pharmacyPro = plans['PHARMACY_PRO']
  const isPro = current?.plan === 'PHARMACY_PRO' && (current?.status === 'ACTIVE' || current?.status === 'CANCELLED')

  const price = cycle === 'YEARLY' ? pharmacyPro.yearly : pharmacyPro.monthly

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
      <div>
        <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.subscriptionEyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
          {t('sub.title')} <span className="text-sw-olive">{t('pro3.pharm.subscriptionAccent')}</span>
        </h1>
        <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">{t('sub.subtitle')}</p>
      </div>

      {/* Current plan card */}
      <Card className={`rounded-[22px] shadow-none ${isPro ? 'border-sw-lime bg-sw-mint' : 'border-sw-hairline bg-sw-card'}`}>
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('sub.current')}</div>
              <div className="mt-1 flex items-center gap-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                {isPro ? (
                  <>
                    <Sparkles className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                    {t('sub.pharmacyPro')}
                  </>
                ) : (
                  <>
                    <Package className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
                    {t('sub.free')}
                  </>
                )}
              </div>
              {isPro && current && (
                <div className="text-sm text-sw-muted mt-1">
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
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('sub.startedAt').replace('Started on ', '')}</div>
                <div className="text-lg font-bold tabular-nums text-sw-forest">{new Date(current.startedAt).toLocaleDateString()}</div>
              </div>
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('sub.expiresAt').replace('Renews on ', '')}</div>
                <div className="text-lg font-bold tabular-nums text-sw-forest">
                  {current.expiresAt ? new Date(current.expiresAt).toLocaleDateString() : '—'}
                </div>
              </div>
            </div>
          )}

          {isPro && current?.status === 'ACTIVE' && (
            <Button variant="outline" size="sm" onClick={cancel} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              {t('sub.cancel')}
            </Button>
          )}
          {isPro && current?.status === 'CANCELLED' && (
            <div className="rounded-[20px] border border-sw-lime bg-sw-card px-4 py-3 text-base text-sw-forest">
              {t('pro3.pharm.cancelledUntil', { date: current.expiresAt ? new Date(current.expiresAt).toLocaleDateString() : t('pro3.pharm.endOfCycle') })}
            </div>
          )}
        </CardContent>
      </Card>

      {data.history.length > 0 && (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest">{t('pharmv2.history')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-sw-hairline">
              {data.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                  <div className="min-w-0">
                    <div className="text-lg font-bold text-sw-forest">{h.plan === 'PHARMACY_PRO' ? t('sub.pharmacyPro') : t('sub.free')}</div>
                    <div className="text-sm text-sw-muted">
                      {new Date(h.startedAt).toLocaleDateString()}
                      {h.expiresAt ? ` – ${new Date(h.expiresAt).toLocaleDateString()}` : ''} · {t(`sub.status.${h.status}`)}
                    </div>
                  </div>
                  <span className="text-xl font-bold tabular-nums text-sw-forest"><Currency amount={h.amount} /></span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Plan comparison */}
      <div>
        <h2 className="mb-4 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">{t('sub.comparison')}</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Free plan */}
          <Card className={`rounded-[22px] border-sw-hairline bg-sw-card shadow-none ${isPro ? 'opacity-70' : 'border-sw-olive/50'}`}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Package className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
                {t('sub.free')}
              </CardTitle>
              <CardDescription className="flex flex-wrap items-baseline gap-2">
                <span className="text-[32px] font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{formatINR(0)}</span>
                <span className="text-base">{t('sub.perMonth')}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <ul className="divide-y divide-sw-hairline">
                {FREE_FEATURES.map((f, i) => (
                  <li key={i} className="flex items-center gap-3 py-2.5 text-base">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-sage">
                      <f.icon className="h-5 w-5 text-sw-forest" aria-hidden />
                    </span>
                    <span>{t(f.label)}</span>
                  </li>
                ))}
              </ul>
              {!isPro && (
                <div className="pt-2">
                  <Sticker tone="lime"><CheckCircle2 className="h-4 w-4" aria-hidden /> {t('pro3.pharm.yourCurrentPlan')}</Sticker>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pharmacy Pro plan */}
          <Card className={`rounded-[22px] shadow-none ${isPro ? 'border-sw-hairline bg-sw-card' : 'border-sw-lime bg-sw-mint'}`}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Sparkles className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                {t('sub.pharmacyPro')}
              </CardTitle>
              <CardDescription className="flex flex-wrap items-baseline gap-2">
                <span className="text-[32px] font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest"><Currency amount={cycle === 'YEARLY' ? pharmacyPro.yearly : pharmacyPro.monthly} /></span>
                <span className="text-base">{cycle === 'YEARLY' ? t('sub.perYear') : t('sub.perMonth')}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Cycle picker */}
              {!isPro && (
                <div>
                  <Label className="mb-2 block text-base font-semibold text-sw-forest">{t('sub.changeCycle')}</Label>
                  <RadioGroup
                    value={cycle}
                    onValueChange={(v) => setCycle(v as any)}
                    className="grid grid-cols-2 gap-2"
                  >
                    <Label htmlFor="cycle-monthly" className="flex min-h-14 cursor-pointer items-center gap-3 rounded-full border border-sw-hairline bg-sw-card px-4 py-2 text-base transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-sage has-[:checked]:border-sw-olive has-[:checked]:bg-sw-mint">
                      <RadioGroupItem id="cycle-monthly" value="MONTHLY" />
                      <div>
                        <div className="font-bold">{t('sub.monthly')}</div>
                        <div className="text-sm text-sw-muted"><Currency amount={pharmacyPro.monthly} />{t('sub.perMonth')}</div>
                      </div>
                    </Label>
                    <Label htmlFor="cycle-yearly" className="flex min-h-14 cursor-pointer items-center gap-3 rounded-full border border-sw-hairline bg-sw-card px-4 py-2 text-base transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-sage has-[:checked]:border-sw-olive has-[:checked]:bg-sw-mint">
                      <RadioGroupItem id="cycle-yearly" value="YEARLY" />
                      <div>
                        <div className="font-bold">{t('sub.yearly')}</div>
                        <div className="text-sm text-sw-muted">
                          <Currency amount={pharmacyPro.yearly} />{t('sub.perYear')}
                          <span className="ms-1 font-semibold text-sw-forest">{t('pro3.pharm.saveAmount', { amount: formatINR(pharmacyPro.monthly * 12 - pharmacyPro.yearly) })}</span>
                        </div>
                      </div>
                    </Label>
                  </RadioGroup>
                </div>
              )}

              {/* Features */}
              <ul className="divide-y divide-sw-hairline">
                {PRO_FEATURES.map((f, i) => (
                  <li key={i} className="flex items-center gap-3 py-2.5 text-base">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-card">
                      <f.icon className="h-5 w-5 text-sw-forest" aria-hidden />
                    </span>
                    <span>{t(f.label)}</span>
                  </li>
                ))}
              </ul>

              {!isPro && (
                <ArrowButton className="w-full" onClick={subscribe} disabled={subscribing}>
                  {subscribing ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CreditCard className="h-5 w-5" aria-hidden />}
                  {t('sub.subscribe')} — <Currency amount={price} />
                </ArrowButton>
              )}
              {!isPro && (
                <p className="text-sm text-sw-muted text-center">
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
