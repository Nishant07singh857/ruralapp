'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { Button } from '@/components/ui/button'
import {
  CheckCircle2, Loader2, CreditCard, Sparkles, Calendar, FileText, Users, Activity, Bell, Stethoscope, XCircle,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { cardClass, fmtDate, PageHead, safeNum, StatusPill, useInFlightGuard } from './shared'
import { Segmented } from '@/components/design/segmented'
import { ProgressRing } from '@/components/design/progress-ring'
import { RichRow } from '@/components/design/rich-row'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { friendlyError } from '@/lib/friendly-error'
import { paySubscriptionWithRazorpay } from '@/components/app/common/razorpay'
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
  { icon: Calendar, labelKey: 'pro3.doc.sub.freeViewAppointments' },
  { icon: Users, labelKey: 'pro3.doc.sub.freeViewPatients' },
  { icon: FileText, labelKey: 'pro3.doc.sub.freeCreateRx' },
]

const PRO_FEATURES = [
  { icon: Calendar, labelKey: 'pro3.doc.sub.proAppointments' },
  { icon: FileText, labelKey: 'pro3.doc.sub.proPrescriptions' },
  { icon: Users, labelKey: 'pro3.doc.sub.proPatients' },
  { icon: Activity, labelKey: 'pro3.doc.sub.proAnalytics' },
  { icon: Bell, labelKey: 'pro3.doc.sub.proReminders' },
]

export function DocSubscriptionView() {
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
    if (!guard.acquire('load')) return
    setError(null)
    try {
      const d = await api.get<PlansData>('/subscriptions')
      setData({ current: d?.current ?? null, history: (d?.history || []).filter(Boolean), plans: d?.plans || {} })
      if (d?.current?.paymentCycle === 'YEARLY' || d?.current?.paymentCycle === 'MONTHLY') setCycle(d.current.paymentCycle)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      guard.release('load')
      setLoading(false)
    }
  }, [guard])

  React.useEffect(() => { load() }, [load])


  const payFor = async (subscriptionId: string) => {
    const outcome = await paySubscriptionWithRazorpay(subscriptionId)
    if (outcome.kind === 'paid') toast.success(t('fix3.planActive'))
    else if (outcome.kind === 'not-configured') toast.info(t('fix3.paymentNotConfigured'))
    else if (outcome.kind === 'dismissed') toast.info(t('fix3.paymentDismissed'))
    else if (outcome.kind === 'pending-verify') toast.info(t('fix3.paymentVerifyPending'))
    else toast.error(outcome.message)
  }

  const subscribe = async () => {
    if (!guard.acquire('subscribe')) return
    setSubscribing(true)
    try {
      // Resume a pending payment instead of creating a duplicate row.
      const pending = data?.history.find((h) => h.plan === 'DOCTOR_PRO' && h.status === 'PAST_DUE')
      const subscriptionId = pending?.id
        || (await api.post<any>('/subscriptions', { plan: 'DOCTOR_PRO', paymentCycle: cycle })).subscription?.id
      if (!subscriptionId) throw new Error(t('pro3.doc.sub.subscribeFailed'))
      await payFor(subscriptionId)
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('pro3.doc.sub.subscribeFailed')))
    } finally {
      guard.release('subscribe')
      setSubscribing(false)
    }
  }

  const cancel = async () => {
    if (!data?.current || !guard.acquire('cancel')) return
    setCancelConfirm(false)
    setCancelling(true)
    try {
      await api.patch(`/subscriptions/${data.current.id}`, { action: 'cancel' })
      toast.success(t('sub.cancelled', { date: data.current.expiresAt ? fmtDate(data.current.expiresAt) : t('pro3.doc.sub.endOfCycle') }))
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('pro3.doc.sub.cancelFailed')))
    } finally {
      guard.release('cancel')
      setCancelling(false)
    }
  }

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error || !data) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error || t('pro3.doc.sub.noData')}
        action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  const current = data.current
  const plans = data.plans
  const doctorPro = { monthly: safeNum(plans['DOCTOR_PRO']?.monthly), yearly: safeNum(plans['DOCTOR_PRO']?.yearly) }
  const isPro = current?.plan === 'DOCTOR_PRO' && (current?.status === 'ACTIVE' || current?.status === 'CANCELLED')

  const price = cycle === 'YEARLY' ? doctorPro.yearly : doctorPro.monthly
  const cycleProgress = (() => {
    if (!current?.expiresAt) return null
    const start = +new Date(current.startedAt); const end = +new Date(current.expiresAt)
    if (!(end > start)) return null
    const pct = Math.min(100, Math.max(0, Math.round(((Date.now() - start) / (end - start)) * 100)))
    const daysLeft = Math.max(0, Math.ceil((end - Date.now()) / 86400000))
    return { pct, daysLeft }
  })()

  return (
    <div className="space-y-4 pb-28 text-sw-ink min-[600px]:pb-4 sm:space-y-6">
      <PageHead
        eyebrow={t('pro3.doc.sub.eyebrow')}
        title={t('pro3.doc.sub.title')}
        accent={t('pro3.doc.sub.accent')}
        sub={t('sub.subtitle')}
      />

      {/* Current plan band */}
      <section
        className={`rounded-card p-5 sm:p-6 ${isPro ? 'bg-sw-forest text-sw-cream' : 'bg-sw-mint text-sw-ink'}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`text-sm font-bold ${isPro ? 'text-sw-lime' : 'text-sw-forest'}`}>
              ✦ {t('sub.current')}
            </p>
            <h2 className={`mt-2 flex items-center gap-2 text-[1.75rem] font-semibold leading-[1.2] tracking-[-0.015em] ${isPro ? 'text-sw-cream' : 'text-sw-forest'}`}>
              {isPro ? (
                <>
                  <Sparkles className="size-8 shrink-0 text-sw-lime" aria-hidden />
                  {t('sub.doctorPro')}
                </>
              ) : (
                <>
                  <Stethoscope className="size-8 shrink-0 text-sw-forest" aria-hidden />
                  {t('sub.free')}
                </>
              )}
            </h2>
            {isPro && current && (
              <p className="mt-2 text-base text-sw-cream">
                {t('sub.paymentCycle')}: {current.paymentCycle === 'YEARLY' ? t('sub.yearly') : t('sub.monthly')} · <Currency amount={current.amount} /> · {t(`sub.status.${current.status}`)}
              </p>
            )}
          </div>
          {current && (
            <StatusPill
              status={current.status}
              label={t(`sub.status.${current.status}`)}
            />
          )}
        </div>

        {isPro && current && cycleProgress && (
          <div className="mt-6 flex flex-wrap items-center gap-5 rounded-card bg-sw-forest-deep px-5 py-4">
            <ProgressRing value={cycleProgress.pct} tone="lime" label={`${cycleProgress.daysLeft}`} sub={t('v6.doc.sub.daysLeft')} />
            <p className="min-w-[200px] flex-1 text-base leading-relaxed text-sw-cream">
              {current.status === 'CANCELLED'
                ? t('pro3.doc.sub.cancelledNote', { date: current.expiresAt ? fmtDate(current.expiresAt) : t('pro3.doc.sub.endOfCycle') })
                : t('v6.doc.sub.renewsHint', { date: current.expiresAt ? fmtDate(current.expiresAt) : '—' })}
            </p>
          </div>
        )}
        {isPro && current && (
          <dl className="mt-6 grid gap-3 min-[480px]:grid-cols-2">
            <div className="rounded-card bg-sw-forest-deep px-4 py-3">
              <dt className="text-sm text-sw-cream">{t('sub.startedLabel')}</dt>
              <dd className="mt-1 text-lg font-bold text-sw-cream">
                {fmtDate(current.startedAt)}
              </dd>
            </div>
            <div className="rounded-card bg-sw-forest-deep px-4 py-3">
              <dt className="text-sm text-sw-cream">{t('sub.renewsLabel')}</dt>
              <dd className="mt-1 text-lg font-bold text-sw-cream">
                {current.expiresAt ? fmtDate(current.expiresAt) : '—'}
              </dd>
            </div>
          </dl>
        )}

        {isPro && current?.status === 'ACTIVE' && (
          <Button
            variant="outline"
            size="sm"
            className="mt-6 min-h-12 w-full px-5 sm:w-auto"
            onClick={() => setCancelConfirm(true)}
            disabled={cancelling}
          >
            {cancelling ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <XCircle className="size-5" aria-hidden />}
            {t('sub.cancel')}
          </Button>
        )}
        {isPro && current?.status === 'CANCELLED' && (
          <p className="mt-6 rounded-card bg-sw-forest-deep px-4 py-3 text-base leading-relaxed text-sw-cream">
            {t('pro3.doc.sub.cancelledNote', {
              date: current.expiresAt
                ? fmtDate(current.expiresAt)
                : t('pro3.doc.sub.endOfCycle'),
            })}
          </p>
        )}
      </section>


      {(() => {
        const pending = data.history.find((h) => h.plan === 'DOCTOR_PRO' && h.status === 'PAST_DUE')
        if (!pending || isPro) return null
        return (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-sw-lime bg-sw-mint px-4 py-3 text-base font-semibold text-sw-forest">
            <span>{t('sub.paymentPending')}</span>
            <Button size="sm" disabled={subscribing} onClick={subscribe}>{t('fix3.payNow')}</Button>
          </div>
        )
      })()}

      {/* Plan comparison */}
      <section aria-label={t('sub.comparison')}>
        <h2 className="mb-4 text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">
          {t('sub.comparison')}
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {/* Free plan */}
          <article className={`${cardClass} ${isPro ? 'bg-sw-sage' : ''}`}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
                <Stethoscope className="size-6 shrink-0 text-sw-olive" aria-hidden />
                {t('sub.free')}
              </h3>
              {!isPro && (
                <Sticker tone="lime">
                  <CheckCircle2 aria-hidden />
                  {t('pro3.doc.sub.yourCurrentPlan')}
                </Sticker>
              )}
            </div>
            <p className="mt-3 text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-sw-forest tabular-nums">
              {formatINR(0)}
              <span className="text-lg font-normal text-sw-muted"> {t('sub.perMonth')}</span>
            </p>
            <ul className="mt-5 space-y-3 border-t border-sw-hairline pt-5">
              {FREE_FEATURES.map((f) => (
                <li key={f.labelKey} className="flex items-center gap-3 text-base text-sw-ink">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                    <f.icon className="size-5" aria-hidden />
                  </span>
                  {t(f.labelKey)}
                </li>
              ))}
            </ul>
          </article>

          {/* Doctor Pro plan */}
          <article className="rounded-card bg-sw-forest p-5 text-sw-cream sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-cream">
                <Sparkles className="size-6 shrink-0 text-sw-lime" aria-hidden />
                {t('sub.doctorPro')}
              </h3>
              {isPro ? (
                <Sticker tone="lime">
                  <CheckCircle2 aria-hidden />
                  {t('pro3.doc.sub.yourCurrentPlan')}
                </Sticker>
              ) : (
                <Sticker tone="lime">{t('pro3.doc.sub.recommended')}</Sticker>
              )}
            </div>
            <p className="mt-3 text-[32px] font-bold leading-[1.15] tracking-[-0.02em] text-sw-cream tabular-nums">
              <Currency amount={doctorPro.monthly} />
              <span className="text-lg font-normal text-sw-cream"> {t('sub.perMonth')}</span>
            </p>
            <p className="mt-1 text-base text-sw-cream">
              <Currency amount={doctorPro.yearly} /> {t('sub.perYear')}
            </p>

            {!isPro && (
              <div className="mt-5 space-y-3">
                <p className="text-base font-bold text-sw-cream">{t('sub.changeCycle')}</p>
                <Segmented
                  options={[
                    { value: 'MONTHLY', label: `${t('sub.monthly')} · ${formatINR(doctorPro.monthly)}` },
                    { value: 'YEARLY', label: `${t('sub.yearly')} · ${formatINR(doctorPro.yearly)}${doctorPro.monthly * 12 > doctorPro.yearly ? ` · ${t('pro3.doc.sub.save', { amount: formatINR(doctorPro.monthly * 12 - doctorPro.yearly) })}` : ''}` },
                  ]}
                  value={cycle}
                  onChange={(v) => setCycle(v as 'MONTHLY' | 'YEARLY')}
                />
                <p className="text-base tabular-nums text-sw-cream">
                  {cycle === 'YEARLY'
                    ? t('v6.doc.sub.yearlyMath', { perMonth: formatINR(Math.round(doctorPro.yearly / 12)) })
                    : t('v6.doc.sub.monthlyMath', { perYear: formatINR(doctorPro.monthly * 12) })}
                </p>
              </div>
            )}

            <ul className="mt-5 space-y-3 border-t border-sw-cream pt-5">
              {PRO_FEATURES.map((f) => (
                <li key={f.labelKey} className="flex items-center gap-3 text-base text-sw-cream">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-forest-deep text-sw-lime">
                    <f.icon className="size-5" aria-hidden />
                  </span>
                  {t(f.labelKey)}
                </li>
              ))}
            </ul>

            {!isPro && (
              <>
                <ArrowButton
                  variant="lime"
                  className="mt-6 w-full"
                  onClick={subscribe}
                  disabled={subscribing}
                >
                  {subscribing ? (
                    <Loader2 className="size-5 animate-spin" aria-hidden />
                  ) : (
                    <CreditCard className="size-5" aria-hidden />
                  )}
                  {t('sub.subscribe')} — <Currency amount={price} />
                </ArrowButton>

              </>
            )}
          </article>
        </div>
      </section>

      <SectionCard title={t('v6.doc.sub.history')} eyebrow={t('v6.doc.sub.historySub')}>
        {data.history.length === 0 ? (
          <EmptyArt kind="doc" title={t('v6.doc.sub.noHistoryTitle')} sub={t('v6.doc.sub.noHistorySub')} />
        ) : (
          <div className="space-y-2">
            {data.history.map((h) => (
              <RichRow
                key={h.id}
                icon={<CreditCard className="size-5" aria-hidden />}
                title={`${h.plan === 'DOCTOR_PRO' ? t('sub.doctorPro') : h.plan || '—'} · ${h.paymentCycle === 'YEARLY' ? t('sub.yearly') : t('sub.monthly')}`}
                sub={`${fmtDate(h.startedAt)}${h.expiresAt ? ` → ${fmtDate(h.expiresAt)}` : ''}`}
                meta={formatINR(safeNum(h.amount))}
                status={t(`sub.status.${h.status}`) || h.status}
                statusTone={h.status === 'ACTIVE' ? 'ok' : 'muted'}
              />
            ))}
          </div>
        )}
      </SectionCard>

      <AlertDialog open={cancelConfirm} onOpenChange={(o) => !cancelling && setCancelConfirm(o)}>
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
