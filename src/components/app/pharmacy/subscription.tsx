'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  CheckCircle2, Loader2, CreditCard, Sparkles, Package, Brain, BarChart3, Users, FileText, Headphones, XCircle, ShoppingBag,
} from 'lucide-react'
import { ErrorState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { PanelHead, ProgressRing, RichRow, Segmented, SkeletonRows, fmtDate, rise } from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { paySubscriptionWithRazorpay } from '@/components/app/common/razorpay'
import { useInFlightGuard } from './pharmacy-utils'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'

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
  const [cancelConfirm, setCancelConfirm] = React.useState(false)
  const guard = useInFlightGuard()

  const load = React.useCallback(async () => {
    setError(null)
    try {
      const d = await api.get<PlansData>('/subscriptions')
      setData({ ...d, current: d.current ?? null, history: d.history ?? [], plans: d.plans ?? {} })
      // Default cycle matches current subscription if any, else MONTHLY
      if (d.current) setCycle(d.current.paymentCycle as any)
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])


  const payFor = async (subscriptionId: string) => {
    const outcome = await paySubscriptionWithRazorpay(subscriptionId)
    if (outcome.kind === 'paid') toast.success(t('fix3.planActive'))
    else if (outcome.kind === 'not-configured') toast.info(t('fix3.paymentNotConfigured'))
    else if (outcome.kind === 'dismissed') toast.info(t('fix3.paymentDismissed'))
    else if (outcome.kind === 'pending-verify') toast.info(t('fix3.paymentVerifyPending'))
    else toast.error(outcome.message)
  }

  const subscribe = async (cycleOverride?: 'MONTHLY' | 'YEARLY') => {
    if (!guard.acquire('subscribe')) return
    setSubscribing(true)
    try {
      // Resume a pending payment instead of creating a duplicate row.
      const pending = data?.history.find((h) => h.plan === 'PHARMACY_PRO' && h.status === 'PAST_DUE')
      const subscriptionId = pending?.id
        || (await api.post<any>('/subscriptions', { plan: 'PHARMACY_PRO', paymentCycle: cycleOverride ?? cycle })).subscription?.id
      if (!subscriptionId) throw new Error(t('pro3.pharm.subscribeFailed'))
      await payFor(subscriptionId)
      await load()
    } catch (e: any) {
      toast.error(friendlyError(e, t('pro3.pharm.subscribeFailed')))
    } finally {
      setSubscribing(false); guard.release('subscribe')
    }
  }

  const cancel = async () => {
    setCancelConfirm(false)
    if (!data?.current) return
    if (!guard.acquire('cancel-sub')) return
    setCancelling(true)
    try {
      await api.patch(`/subscriptions/${data.current.id}`, { action: 'cancel' })
      toast.success(t('sub.cancelled', { date: data.current.expiresAt ? fmtDate(data.current.expiresAt) : 'end of cycle' }))
      load()
    } catch (e: any) {
      toast.error(friendlyError(e, t('pro3.pharm.cancelFailed')))
    } finally {
      setCancelling(false); guard.release('cancel-sub')
    }
  }

  if (loading) return <SkeletonRows label={t('common.loading')} />
  if (error || !data) return <ErrorState message={error || t('pro3.pharm.noData')} onRetry={load} />

  const current = data.current
  const plans = data.plans
  const pharmacyPro = plans['PHARMACY_PRO'] ?? { monthly: 0, yearly: 0, features: [] }
  const isPro = current?.plan === 'PHARMACY_PRO' && (current?.status === 'ACTIVE' || current?.status === 'CANCELLED')
  // Expired plan: GET returns current=null once expiresAt passes, so
  // without this the panel silently fell back to "Free" with no renew
  // path. History still holds the ended plan — surface it + renew
  // through the same subscribe/checkout flow (never fake success:
  // activation still waits for captured payment).
  const expiredPlan = !isPro
    ? data.history.find((h) => h.plan === 'PHARMACY_PRO' && (
        h.status === 'EXPIRED'
        || ((h.status === 'ACTIVE' || h.status === 'CANCELLED') && h.expiresAt != null && new Date(h.expiresAt).getTime() <= Date.now())
      ))
    : undefined

  const price = cycle === 'YEARLY' ? (pharmacyPro?.yearly ?? 0) : (pharmacyPro?.monthly ?? 0)

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.subscriptionEyebrow')}
        title={t('sub.title')}
        accent={t('pro3.pharm.subscriptionAccent')}
        sub={t('sub.subtitle')}
      />

      {/* Current plan card */}
      <Card className={`rounded-[20px] shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)] ${isPro ? 'border-sw-lime bg-sw-mint' : 'border-sw-hairline bg-sw-card'}`}>
        <CardContent className="p-5 sm:p-6 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('sub.current')}</div>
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

          {isPro && current && current.expiresAt && (() => {
            const total = Math.max(1, (new Date(current.expiresAt).getTime() - new Date(current.startedAt).getTime()) / 86400000)
            const left = Math.max(0, Math.ceil((new Date(current.expiresAt).getTime() - Date.now()) / 86400000))
            return (
              <div className="flex items-center gap-4">
                <ProgressRing
                  value={Math.min(100, Math.round((left / total) * 100))}
                  size={72}
                  label={String(left)}
                  sub={t('pharmv6.subscription.daysLeft')}
                />
                <div className="min-w-0 flex-1 space-y-3">
                  <p className="text-base leading-relaxed text-sw-muted">
                    {t('pharmv6.subscription.daysLeftHint', { n: left })}
                  </p>
                  <div role="img" aria-label={t('pharmv6.subscription.daysLeftHint', { n: left })} className="ph-thinbar overflow-hidden rounded-full bg-sw-card">
                    <div className="h-full rounded-full bg-sw-forest transition-[width] duration-250 ease-out motion-reduce:transition-none" style={{ width: `${Math.min(100, Math.round((left / total) * 100))}%` }} />
                  </div>
                </div>
              </div>
            )
          })()}
          {isPro && current && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('sub.startedLabel')}</div>
                <div className="text-lg font-bold tabular-nums text-sw-forest">{fmtDate(current.startedAt)}</div>
              </div>
              <div className="rounded-[20px] bg-sw-card px-4 py-3">
                <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('sub.renewsLabel')}</div>
                <div className="text-lg font-bold tabular-nums text-sw-forest">
                  {current.expiresAt ? fmtDate(current.expiresAt) : '—'}
                </div>
              </div>
            </div>
          )}

          {isPro && current?.status === 'ACTIVE' && (
            <Button variant="outline" size="sm" onClick={() => setCancelConfirm(true)} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              {t('sub.cancel')}
            </Button>
          )}
          {isPro && current?.status === 'CANCELLED' && (
            <div className="rounded-[20px] border border-sw-lime bg-sw-card px-4 py-3 text-base text-sw-forest">
              {t('pro3.pharm.cancelledUntil', { date: current.expiresAt ? fmtDate(current.expiresAt) : t('pro3.pharm.endOfCycle') })}
            </div>
          )}
        </CardContent>
      </Card>


      {expiredPlan && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-destructive/40 bg-destructive/10 px-4 py-3">
          <span className="min-w-0">
            <span className="block text-base font-bold text-destructive">{t('pharmv8.subExpiredTitle')}</span>
            <span className="block text-sm text-sw-ink dark:text-sw-cream">
              {t('pharmv8.subExpiredBody', { date: expiredPlan.expiresAt ? fmtDate(expiredPlan.expiresAt) : '—' })}
            </span>
          </span>
          <Button
            size="sm"
            disabled={subscribing}
            aria-busy={subscribing || undefined}
            onClick={() => { const c = expiredPlan.paymentCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY'; setCycle(c); void subscribe(c) }}
          >
            {subscribing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CreditCard className="h-4 w-4" aria-hidden />}
            {t('pharmv8.subRenew')}
          </Button>
        </div>
      )}

      {(() => {
        const pending = data.history.find((h) => h.plan === 'PHARMACY_PRO' && h.status === 'PAST_DUE')
        if (!pending || isPro) return null
        return (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-sw-lime bg-sw-mint px-4 py-3 text-base font-semibold text-sw-forest">
            <span>{t('sub.paymentPending')}</span>
            <Button size="sm" disabled={subscribing} onClick={() => void subscribe()}>{t('fix3.payNow')}</Button>
          </div>
        )
      })()}

      {data.history.length > 0 && (
        <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
          <CardHeader className="pb-2">
            <CardTitle className="flex flex-wrap items-center gap-2 text-xl font-bold tracking-[-0.02em] text-sw-forest">{t('pharmv2.history')}<span aria-hidden className="size-2.5 rounded-full bg-sw-forest" /><span className="ph-listhead-count bg-sw-mint text-sw-forest">{data.history.length}</span></CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {data.history.map((h, idx) => (
                <div key={h.id} {...rise(idx)}>
                  <RichRow
                    icon={<Sparkles className="h-5 w-5" aria-hidden />}
                    title={h.plan === 'PHARMACY_PRO' ? t('sub.pharmacyPro') : t('sub.free')}
                    sub={`${fmtDate(h.startedAt)}${h.expiresAt ? ` – ${fmtDate(h.expiresAt)}` : ''}`}
                    status={t(`sub.status.${h.status}`)}
                    statusTone={h.status === 'ACTIVE' ? 'forest' : 'muted'}
                    right={<span className="ph-amount text-sw-forest"><Currency amount={h.amount} /></span>}
                  />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Plan comparison */}
      <div>
        <h2 className="mb-3 text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">{t('sub.comparison')}</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {/* Free plan */}
          <Card className={`rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)] ${isPro ? '' : 'border-sw-olive/50'}`}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Package className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
                {t('sub.free')}
              </CardTitle>
              <CardDescription className="flex flex-wrap items-baseline gap-2">
                <span className="text-[32px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{formatINR(0)}</span>
                <span className="text-base">{t('sub.perMonth')}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <ul className="divide-y divide-sw-hairline">
                {FREE_FEATURES.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 py-1 text-base">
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
          <Card className={`rounded-[20px] shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)] ${isPro ? 'border-sw-hairline bg-sw-card' : 'border-sw-lime bg-sw-mint'}`}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Sparkles className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                {t('sub.pharmacyPro')}
              </CardTitle>
              <CardDescription className="flex flex-wrap items-baseline gap-2">
                <span className="text-[32px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest"><Currency amount={cycle === 'YEARLY' ? pharmacyPro.yearly : pharmacyPro.monthly} /></span>
                <span className="text-base">{cycle === 'YEARLY' ? t('sub.perYear') : t('sub.perMonth')}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Cycle picker */}
              {!isPro && (
                <div>
                  <p className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink mb-2 text-base text-sw-forest">{t('sub.changeCycle')}</p>
                  <Segmented
                    ariaLabel={t('sub.changeCycle')}
                    value={cycle}
                    onChange={(v) => setCycle(v as 'MONTHLY' | 'YEARLY')}
                    options={[
                      { value: 'MONTHLY', label: `${t('sub.monthly')} · ${formatINR(pharmacyPro.monthly)}${t('sub.perMonth')}` },
                      { value: 'YEARLY', label: `${t('sub.yearly')} · ${formatINR(pharmacyPro.yearly)}${t('sub.perYear')}`, badge: t('pro3.pharm.saveAmount', { amount: formatINR(pharmacyPro.monthly * 12 - pharmacyPro.yearly) }) },
                    ]}
                  />
                </div>
              )}

              {cycle === 'YEARLY' && pharmacyPro.monthly * 12 > pharmacyPro.yearly && (
                <p className="text-base font-bold text-sw-forest">
                  {t('fix3.yearlySaving', {
                    amount: formatINR(pharmacyPro.monthly * 12 - pharmacyPro.yearly),
                    months: Math.max(1, Math.round((pharmacyPro.monthly * 12 - pharmacyPro.yearly) / pharmacyPro.monthly)),
                  })}
                </p>
              )}

              {/* Features */}
              <ul className="divide-y divide-sw-hairline">
                {PRO_FEATURES.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 py-1 text-base">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-card">
                      <f.icon className="h-5 w-5 text-sw-forest" aria-hidden />
                    </span>
                    <span>{t(f.label)}</span>
                  </li>
                ))}
              </ul>

              {!isPro && (
                <ArrowButton className="w-full" onClick={() => void subscribe()} disabled={subscribing} aria-busy={subscribing}>
                  {subscribing ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CreditCard className="h-5 w-5" aria-hidden />}
                  {expiredPlan ? t('pharmv8.subRenew') : t('sub.subscribe')} — <Currency amount={price} />
                </ArrowButton>
              )}

            </CardContent>
          </Card>
        </div>
      </div>

      <AlertDialog open={cancelConfirm} onOpenChange={setCancelConfirm}>
        <AlertDialogContent className="ph-sec ph-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('fix3.cancelConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('fix3.cancelConfirmBody', { date: current?.expiresAt ? fmtDate(current.expiresAt) : '—' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-12 rounded-full px-5 text-base font-bold">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction className="min-h-12 rounded-full bg-destructive px-5 text-base font-bold text-destructive-foreground" onClick={cancel}>
              {t('sub.cancel')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
