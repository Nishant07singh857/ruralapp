'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { HeartPulse, Pill, FlaskConical, Stethoscope, Check, Plus, Loader2, Lock, ArrowUpRight, CalendarCheck } from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, ListSearch, ProgressRing, ShowMore, fmtDate, safeNumber, tOr, useInFlightGuard, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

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

const selectClass =
  'min-h-14 w-full rounded-2xl border border-input bg-sw-card px-5 text-base text-sw-ink outline-none focus-visible:border-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/40'

export function CarePlanView() {
  const t = useT()
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const [plans, setPlans] = React.useState<CarePlan[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [upgrade, setUpgrade] = React.useState<{ monthlyPaise: number } | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [showCreate, setShowCreate] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const visible = useVisibleCount(6, search)
  const [form, setForm] = React.useState({
    title: '', condition: 'DIABETES', itemTitle: '', itemType: 'REFILL', intervalDays: 30,
  })

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: CarePlan[] }>('/care-plans')
      setPlans(Array.isArray(data.items) ? data.items : [])
      setUpgrade(null)
    } catch (e: any) {
      if (e?.status === 402 || e?.code === 'PLAN_UPGRADE_REQUIRED') {
        setUpgrade({ monthlyPaise: safeNumber(e?.raw?.error?.upgrade?.monthlyPaise, 9900) || 9900 })
      } else {
        setError(friendlyError(e))
      }
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const [payUrl, setPayUrl] = React.useState('')
  const subscribe = async () => {
    if (!guard.tryStart(String('subscribe'))) return
    setBusy('subscribe')
    try {
      const data = await api.post<any>('/subscriptions/start', {
        plan: 'PATIENT_CARE', paymentCycle: 'MONTHLY',
      })
      if (data.shortUrl) {
        // Real link the patient taps — window.open after await gets
        // popup-blocked on phones.
        setPayUrl(data.shortUrl)
      } else {
        toast.info(t('carePlan.paymentPending'))
      }
    } catch (e: any) {
      // Recurring billing not configured yet — say so, never fake success.
      toast.error(e?.status === 503 ? t('carePlan.billingNotConfigured') : friendlyError(e))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const create = async () => {
    if (!form.title.trim()) { toast.error(tOr(t, 'carePlan.titleRequired', 'Give your care plan a title')); return }
    if (!Number.isFinite(form.intervalDays) || form.intervalDays < 1 || form.intervalDays > 365) {
      toast.error(t('pat.intervalRange'))
      return
    }
    if (!guard.tryStart(String('create'))) return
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
      toast.error(friendlyError(e))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const markDone = async (planId: string, item: CareItem) => {
    if (!guard.tryStart(String(item.id))) return
    setBusy(item.id)
    try {
      await api.patch(`/care-plans/${planId}`, {
        completion: { itemId: item.id, status: 'DONE' },
      })
      toast.success(t('carePlan.markedDone'))
      await load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  if (loading && plans.length === 0 && !upgrade) return <DesignLoadingState label={t('carePlan.loading')} rows={3} />
  if (error && plans.length === 0) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={load}>
            {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }

  if (upgrade) {
    return (
      <div className="mx-auto max-w-xl pb-4">
        <section className="p-focal p-rise p-6 text-center sm:p-8">
          <span
            aria-hidden
            className="mx-auto flex size-16 items-center justify-center rounded-full bg-sw-lime text-sw-forest"
          >
            <Lock className="size-8" />
          </span>
          <Eyebrow tone="lime" className="mt-5 justify-center">
            {t('pat2.care.eyebrow')}
          </Eyebrow>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">{t('carePlan.title')}</h2>
          <p className="mx-auto mt-3 max-w-prose text-base leading-relaxed text-sw-cream/85">
            {t('pat.careBenefits')}
          </p>
          <p className="mx-auto mt-2 max-w-prose text-base leading-relaxed text-sw-cream/85">
            {t('carePlan.upgradeBody')}
          </p>
          <p className="mt-5 text-3xl font-semibold tabular-nums text-sw-lime">
            {t('carePlan.pricePerMonth', { rupees: Math.round(safeNumber(upgrade.monthlyPaise, 9900) / 100) })}
          </p>
          <ArrowButton
            variant="lime"
            onClick={subscribe}
            disabled={busy === 'subscribe'}
            className="mt-6 w-full justify-center"
          >
            {busy === 'subscribe' ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              t('carePlan.subscribe')
            )}
          </ArrowButton>
          {payUrl && (
            <a
              href={payUrl} target="_blank" rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-14 items-center justify-center rounded-full bg-sw-cream px-6 text-base font-semibold text-sw-forest"
            >
              {t('pat.careOpenPay')}
            </a>
          )}
        </section>
      </div>
    )
  }

  const dueText = (item: CareItem) =>
    safeNumber(item.overdueDays) > 0
      ? t('carePlan.overdueDays', { days: safeNumber(item.overdueDays) })
      : item.nextDueAt
        ? t('carePlan.dueOn', {
            date: fmtDate(item.nextDueAt),
          })
        : t('carePlan.noNextDue')

  const filteredPlans = plans.filter((plan) => {
    const q = search.trim().toLowerCase()
    return !q || `${plan.title || ''} ${(Array.isArray(plan.conditions) ? plan.conditions : []).join(' ')}`.toLowerCase().includes(q)
  })

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Eyebrow>{t('pat2.care.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
            {t('carePlan.title')}
          </h1>
          <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">
            {t('carePlan.subtitle')}
          </p>
        </div>
        <ArrowButton size="sm" onClick={() => setShowCreate((v) => !v)}>
          <span className="inline-flex items-center gap-1.5">
            <Plus className="size-5" aria-hidden />
            {t('carePlan.newPlan')}
          </span>
        </ArrowButton>
      </header>

      {showCreate && (
        <section className="space-y-4 p-card p-5 sm:p-6">
          <div className="space-y-2">
            <Label htmlFor="care-plan-title" className="text-base font-semibold text-sw-forest">
              {t('pat2.care.planName')}
            </Label>
            <Input
              id="care-plan-title"
              placeholder={t('carePlan.planTitlePlaceholder')}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="care-condition" className="text-base font-semibold text-sw-forest">
                {t('carePlan.condition')}
              </Label>
              <select
                id="care-condition"
                className={selectClass}
                value={form.condition}
                onChange={(e) => setForm({ ...form, condition: e.target.value })}
              >
                {['DIABETES', 'HYPERTENSION', 'THYROID', 'ASTHMA', 'HEART_DISEASE', 'OTHER'].map((c) => (
                  <option key={c} value={c}>{t(`carePlan.condition.${c}`)}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="care-item-type" className="text-base font-semibold text-sw-forest">
                {t('carePlan.itemType')}
              </Label>
              <select
                id="care-item-type"
                className={selectClass}
                value={form.itemType}
                onChange={(e) => setForm({ ...form, itemType: e.target.value })}
              >
                {['REFILL', 'LAB', 'CONSULT'].map((c) => (
                  <option key={c} value={c}>{t(`carePlan.type.${c}`)}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <div className="space-y-2">
              <Label htmlFor="care-item-title" className="text-base font-semibold text-sw-forest">
                {t('pat2.care.firstItem')}
              </Label>
              <Input
                id="care-item-title"
                placeholder={t('carePlan.itemTitlePlaceholder')}
                value={form.itemTitle}
                onChange={(e) => setForm({ ...form, itemTitle: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="care-interval" className="text-base font-semibold text-sw-forest">
                {t('carePlan.everyDays')}
              </Label>
              <Input
                id="care-interval"
                type="number" min={1} max={365}
                value={form.intervalDays}
                onChange={(e) => setForm({ ...form, intervalDays: Math.min(365, Math.max(1, Number(e.target.value) || 30)) })}
              />
            </div>
          </div>
          <ArrowButton
            onClick={create}
            disabled={busy === 'create' || !form.title.trim()}
            className="w-full justify-center"
          >
            {busy === 'create' ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              t('carePlan.create')
            )}
          </ArrowButton>
        </section>
      )}

      {error && plans.length > 0 ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" className="min-h-12 rounded-full border border-sw-hairline px-4 font-semibold" onClick={load}>{t('common.retry')}</button>
        </p>
      ) : null}
      {plans.length > 3 ? (
        <ListSearch value={search} onChange={setSearch}
          placeholder={tOr(t, 'carePlan.search', 'Search care plans')}
          label={tOr(t, 'carePlan.search', 'Search care plans')} />
      ) : null}
      {plans.length === 0 && !showCreate ? (
        <EmptyArt kind="heart"
         
          title={t('carePlan.empty')}
          sub={t('carePlan.emptyBody')}
          action={
            <ArrowButton onClick={() => setShowCreate(true)}>
              {t('carePlan.newPlan')}
            </ArrowButton>
          }
        />
      ) : (
        filteredPlans.slice(0, visible.count).map((plan) => {
          const planItems = Array.isArray(plan.items) ? plan.items : []
          const dueItems = planItems.filter((i) => i.reminderDue || safeNumber(i.overdueDays) > 0)
          const upcomingItems = planItems.filter((i) => !i.reminderDue && safeNumber(i.overdueDays) <= 0)
          return (
            <article
              key={plan.id}
              className="p-card p-rise space-y-5 p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="me-1 text-xl font-semibold text-sw-forest">{plan.title}</h2>
                {(Array.isArray(plan.conditions) ? plan.conditions : []).map((c) => (
                  <Sticker key={c} tone="sage">
                    {t(`carePlan.condition.${c}`)}
                  </Sticker>
                ))}
                {plan.adherence?.rate != null && (
                  <Sticker tone="lime">
                    {t('carePlan.adherence', { percent: Math.round(Math.min(1, Math.max(0, safeNumber(plan.adherence?.rate))) * 100) })}
                  </Sticker>
                )}
              </div>

              {plan.adherence?.rate != null && (
                <div className="flex flex-wrap items-center gap-5 rounded-card bg-sw-sage p-5">
                  <ProgressRing
                    value={Math.round(Math.min(1, Math.max(0, safeNumber(plan.adherence?.rate))) * 100)}
                    label={t('carePlan.adherence', { percent: Math.round(Math.min(1, Math.max(0, safeNumber(plan.adherence?.rate))) * 100) })}
                    sub={`${safeNumber(plan.adherence?.done)}/${safeNumber(plan.adherence?.expected)}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-semibold text-sw-forest">
                      {t('carePlan.adherence', { percent: Math.round(Math.min(1, Math.max(0, safeNumber(plan.adherence?.rate))) * 100) })}
                    </p>
                    <p className="mt-1 text-base text-sw-muted">
                      {safeNumber(plan.adherence?.done)}/{safeNumber(plan.adherence?.expected)}
                    </p>
                  </div>
                </div>
              )}

              {planItems.length === 0 ? (
                <p className="rounded-card bg-sw-sage p-4 text-base text-sw-muted">
                  {t('carePlan.noItems')}
                </p>
              ) : (
                <>
                  {dueItems.length > 0 ? (
                    <section aria-label={t('pat2.care.dueNow')}>
                      <h3 className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                        <CalendarCheck className="size-6 text-sw-olive" aria-hidden />
                        {t('pat2.care.dueNow')}
                      </h3>
                      <ul className="mt-3 space-y-3">
                        {dueItems.map((item) => {
                          const Icon = TYPE_ICON[item.type] || HeartPulse
                          return (
                            <li
                              key={item.id}
                              className="flex flex-wrap items-center gap-4 rounded-card bg-sw-sage p-4 sm:p-5"
                            >
                              <span
                                aria-hidden
                                className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest"
                              >
                                <Icon className="size-6" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-lg leading-snug font-semibold text-sw-forest">
                                  {item.title}
                                </p>
                                <p
                                  className={`mt-0.5 text-base ${
                                    item.overdueDays > 0
                                      ? 'font-semibold text-destructive'
                                      : 'text-sw-muted'
                                  }`}
                                >
                                  {dueText(item)}
                                  {' · '}
                                  {t('carePlan.everyDaysLabel', { days: item.intervalDays })}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {(item.type === 'REFILL' || item.type === 'MEDICATION') && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setView('refills')}
                                  >
                                    <Pill className="size-5" aria-hidden />
                                    {t('pat2.care.refillLink')}
                                    <ArrowUpRight className="size-5 rtl:-scale-x-100" aria-hidden />
                                  </Button>
                                )}
                                {item.reminderDue && (
                                  <Button
                                    size="sm"
                                    disabled={busy === item.id}
                                    onClick={() => markDone(plan.id, item)}
                                  >
                                    {busy === item.id ? (
                                      <Loader2 className="size-5 animate-spin" aria-hidden />
                                    ) : (
                                      <>
                                        <Check className="size-5" aria-hidden />
                                        {t('carePlan.done')}
                                      </>
                                    )}
                                  </Button>
                                )}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  ) : (
                    <p className="flex items-center gap-2.5 rounded-card bg-sw-mint p-4 text-base font-medium text-sw-forest">
                      <Check className="size-6 shrink-0 text-sw-olive" aria-hidden />
                      {t('pat2.care.allCaughtUp')}
                    </p>
                  )}

                  {upcomingItems.length > 0 && (
                    <section aria-label={t('pat2.care.comingUp')}>
                      <h3 className="text-lg font-semibold text-sw-forest">
                        {t('pat2.care.comingUp')}
                      </h3>
                      <ul className="mt-1 divide-y divide-sw-hairline">
                        {upcomingItems.map((item) => {
                          const Icon = TYPE_ICON[item.type] || HeartPulse
                          return (
                            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3.5">
                              <span
                                aria-hidden
                                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest"
                              >
                                <Icon className="size-5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-base font-medium text-sw-ink">{item.title}</p>
                                <p className="text-sm text-sw-muted">
                                  {dueText(item)}
                                  {' · '}
                                  {t('carePlan.everyDaysLabel', { days: item.intervalDays })}
                                </p>
                              </div>
                              {(item.type === 'REFILL' || item.type === 'MEDICATION') && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setView('refills')}
                                >
                                  {t('pat2.care.refillLink')}
                                  <ArrowUpRight className="size-5 rtl:-scale-x-100" aria-hidden />
                                </Button>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  )}
                </>
              )}
            </article>
          )
        })
      )}
      {plans.length > 0 && filteredPlans.length === 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<button type="button" className="min-h-12 rounded-full border border-sw-hairline px-5 font-semibold" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</button>} />
      ) : null}
      <ShowMore shown={Math.min(visible.count, filteredPlans.length)} total={filteredPlans.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filteredPlans.length)} of ${filteredPlans.length}`, { shown: Math.min(visible.count, filteredPlans.length), total: filteredPlans.length })} />
    </div>
  )
}
