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
import { cardClass, fmtDate, PageHead, StatusPill } from './shared'
import { Segmented } from '@/components/design/segmented'
import { ProgressRing } from '@/components/design/progress-ring'
import { RichRow } from '@/components/design/rich-row'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { friendlyError } from '@/lib/friendly-error'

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

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await api.get<PlansData>('/subscriptions')
      setData(d)
      if (d.current) setCycle(d.current.paymentCycle as any)
    } catch (e: any) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const subscribe = async () => {
    setSubscribing(true)
    try {
      await api.post('/subscriptions', { plan: 'DOCTOR_PRO', paymentCycle: cycle })
      toast.info(t('sub.paymentPending'))
      load()
    } catch (e: any) {
      toast.error(friendlyError(e, t('pro3.doc.sub.subscribeFailed')))
    } finally {
      setSubscribing(false)
    }
  }

  const cancel = async () => {
    if (!data?.current) return
    setCancelling(true)
    try {
      await api.patch(`/subscriptions/${data.current.id}`, { action: 'cancel' })
      toast.success(t('sub.cancelled', { date: data.current.expiresAt ? fmtDate(data.current.expiresAt) : t('pro3.doc.sub.endOfCycle') }))
      load()
    } catch (e: any) {
      toast.error(friendlyError(e, t('pro3.doc.sub.cancelFailed')))
    } finally {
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
  const doctorPro = plans['DOCTOR_PRO']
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
    <div className="space-y-4 pb-4 text-sw-ink sm:space-y-6">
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
            <p className={`text-sm font-extrabold ${isPro ? 'text-sw-lime' : 'text-sw-forest'}`}>
              ✦ {t('sub.current')}
            </p>
            <h2 className={`mt-2 flex items-center gap-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] ${isPro ? 'text-sw-cream' : 'text-sw-forest'}`}>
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
              <p className="mt-2 text-base text-sw-cream/85">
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
            <p className="min-w-[200px] flex-1 text-base leading-relaxed text-sw-cream/85">
              {current.status === 'CANCELLED'
                ? t('pro3.doc.sub.cancelledNote', { date: current.expiresAt ? fmtDate(current.expiresAt) : t('pro3.doc.sub.endOfCycle') })
                : t('v6.doc.sub.renewsHint', { date: current.expiresAt ? fmtDate(current.expiresAt) : '—' })}
            </p>
          </div>
        )}
        {isPro && current && (
          <dl className="mt-6 grid gap-3 min-[480px]:grid-cols-2">
            <div className="rounded-card bg-sw-forest-deep px-4 py-3">
              <dt className="text-sm text-sw-cream/75">{t('sub.startedLabel')}</dt>
              <dd className="mt-1 text-lg font-bold text-sw-cream">
                {fmtDate(current.startedAt)}
              </dd>
            </div>
            <div className="rounded-card bg-sw-forest-deep px-4 py-3">
              <dt className="text-sm text-sw-cream/75">{t('sub.renewsLabel')}</dt>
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
            onClick={cancel}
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

      {/* Plan comparison */}
      <section aria-label={t('sub.comparison')}>
        <h2 className="mb-4 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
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
            <p className="mt-3 text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] text-sw-forest tabular-nums">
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
            <p className="mt-3 text-[32px] font-extrabold leading-[1.15] tracking-[-0.02em] text-sw-cream tabular-nums">
              <Currency amount={doctorPro.monthly} />
              <span className="text-lg font-normal text-sw-cream/75"> {t('sub.perMonth')}</span>
            </p>
            <p className="mt-1 text-base text-sw-cream/85">
              <Currency amount={doctorPro.yearly} /> {t('sub.perYear')}
            </p>

            {!isPro && (
              <div className="mt-5 space-y-3">
                <p className="text-base font-bold text-sw-cream">{t('sub.changeCycle')}</p>
                <Segmented
                  options={[
                    { value: 'MONTHLY', label: `${t('sub.monthly')} · ${formatINR(doctorPro.monthly)}` },
                    { value: 'YEARLY', label: `${t('sub.yearly')} · ${formatINR(doctorPro.yearly)} · ${t('pro3.doc.sub.save', { amount: formatINR(doctorPro.monthly * 12 - doctorPro.yearly) })}` },
                  ]}
                  value={cycle}
                  onChange={(v) => setCycle(v as 'MONTHLY' | 'YEARLY')}
                />
                <p className="text-base tabular-nums text-sw-cream/85">
                  {cycle === 'YEARLY'
                    ? t('v6.doc.sub.yearlyMath', { perMonth: formatINR(Math.round(doctorPro.yearly / 12)) })
                    : t('v6.doc.sub.monthlyMath', { perYear: formatINR(doctorPro.monthly * 12) })}
                </p>
              </div>
            )}

            <ul className="mt-5 space-y-3 border-t border-sw-cream/20 pt-5">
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
                <p className="mt-3 text-center text-base leading-relaxed text-sw-cream/80">
                  {t('sub.paymentPending')}
                </p>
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
                title={`${h.plan === 'DOCTOR_PRO' ? t('sub.doctorPro') : h.plan} · ${h.paymentCycle === 'YEARLY' ? t('sub.yearly') : t('sub.monthly')}`}
                sub={`${fmtDate(h.startedAt)}${h.expiresAt ? ` → ${fmtDate(h.expiresAt)}` : ''}`}
                meta={formatINR(h.amount)}
                status={t(`sub.status.${h.status}`) || h.status}
                statusTone={h.status === 'ACTIVE' ? 'ok' : 'muted'}
              />
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
