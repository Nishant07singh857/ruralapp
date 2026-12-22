'use client'

// Screen 9 Mere referral — chain timeline asal status/timestamp par,
// kuch bhi bana-banaaya nahi: jo kadam server ne nahi bataya, wo khali
// (baki) dikhta hai, ho gaya nahi.

import * as React from 'react'
import { Check, Clock } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'
import { fetchReferrals } from './asha-api'
import { REFERRAL_STEPS, referralStep, signKeyForCode, type ReferralStep } from './logic'
import { normalizeResult, RESULT_ORDER, type AshaReferral } from './types'
import { kindLabelKey } from './home'
import {
  EmptyBlock, ErrorBlock, LangPill, ResultPill, ScreenHead,
  SkeletonList, SyncBanner, formatDateTime, useLoad,
} from './ui'

const STEP_TIME_FIELD: Record<ReferralStep, keyof AshaReferral> = {
  SENT: 'createdAt',
  SEEN: 'seenAt',
  LAB: 'labAt',
  DISPENSED: 'dispensedAt',
  CLOSED: 'closedAt',
}

function stepTime(referral: AshaReferral, step: ReferralStep): string | null {
  const direct = referral[STEP_TIME_FIELD[step]]
  if (typeof direct === 'string' && direct) return direct
  const event = (referral.events ?? []).find((e) => referralStep(e.status) === step)
  return event?.createdAt ?? null
}

function ReferralCard({ referral }: { referral: AshaReferral }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const currentIndex = REFERRAL_STEPS.indexOf(referralStep(referral.status))
  const urgency = normalizeResult(referral.urgency)

  return (
    <article
      className={cn(
        'rounded-sheet border bg-sw-card p-4 sm:p-5',
        urgency === 'RED' && referralStep(referral.status) !== 'CLOSED'
          ? 'border-destructive/50'
          : 'border-sw-hairline',
      )}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-2xl font-extrabold leading-tight text-sw-ink">
            {referral.member?.name ?? '—'}
          </h2>
          <p className="mt-0.5 text-base leading-snug text-sw-muted">
            {referral.member?.kind ? t(kindLabelKey(referral.member.kind)) : ''}
            {referral.household?.headName ? ` · ${referral.household.headName}` : ''}
            {referral.household?.village ? ` · ${referral.household.village}` : ''}
          </p>
        </div>
        <ResultPill result={referral.urgency} />
      </div>

      {referral.reason ? (
        <p className="mt-2 break-words text-lg leading-snug text-sw-ink">{referral.reason}</p>
      ) : null}
      <p className="mt-1 text-base font-semibold text-sw-muted">
        {formatDateTime(referral.createdAt, lang)}
        {referralStep(referral.status) !== 'CLOSED'
          ? ` · ${Math.max(0, Math.floor((Date.now() - new Date(referral.createdAt).getTime()) / 3_600_000))}h`
          : ''}
      </p>
      {referral.signs && referral.signs.length > 0 ? (
        <p className="mt-1 text-base leading-snug text-sw-muted">
          {referral.signs
            .map((code) => (signKeyForCode(code) ? t(`asha.sign.${signKeyForCode(code)}`) : code))
            .join(' · ')}
        </p>
      ) : null}

      <ol className="mt-4 space-y-0" aria-label={t('asha.referrals.chainTitle')}>
        {REFERRAL_STEPS.map((step, i) => {
          const time = stepTime(referral, step)
          const done = i < currentIndex || (i === currentIndex && !!time) ||
            (step === 'SENT' && !!time)
          const isCurrent = i === currentIndex && referralStep(referral.status) !== 'CLOSED'
          return (
            <li key={step} className="relative flex gap-3 pb-4 last:pb-0">
              {i < REFERRAL_STEPS.length - 1 ? (
                <span
                  aria-hidden
                  className={cn(
                    'absolute start-[15px] top-9 h-[calc(100%-2rem)] w-0.5 rounded-full',
                    done ? 'bg-sw-forest' : 'bg-sw-hairline',
                  )}
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  'relative flex size-8 shrink-0 items-center justify-center rounded-full',
                  done
                    ? 'bg-sw-forest text-sw-lime'
                    : isCurrent
                      ? 'bg-sw-lime text-sw-forest ring-4 ring-sw-mint'
                      : 'border border-sw-hairline bg-sw-sage text-sw-muted',
                )}
              >
                {done ? <Check className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
              </span>
              <span className="min-w-0 pt-0.5">
                <span
                  className={cn(
                    'block text-lg leading-tight',
                    done || isCurrent ? 'font-extrabold text-sw-ink' : 'font-semibold text-sw-muted',
                  )}
                >
                  {t(`asha.referrals.chain.${step.toLowerCase()}`)}
                </span>
                <span className="block text-base leading-snug text-sw-muted">
                  {time ? formatDateTime(time, lang) : t('asha.referrals.pendingStep')}
                </span>
              </span>
            </li>
          )
        })}
      </ol>

      {(referral.events ?? []).some((e) => e.note) ? (
        <ul className="mt-2 space-y-1 border-t border-sw-hairline pt-3">
          {(referral.events ?? [])
            .filter((e) => e.note && e.note !== referral.reason)
            .map((event, i) => (
              <li key={i} className="break-words text-base leading-snug text-sw-muted">
                {formatDateTime(event.createdAt, lang)} — {event.note}
              </li>
            ))}
        </ul>
      ) : null}
    </article>
  )
}

export function AshaReferrals() {
  const t = useT()
  const [filter, setFilter] = React.useState<'open' | 'closed' | 'all'>('open')
  const { data, error, loading, reload } = useLoad(fetchReferrals)
  const sorted = React.useMemo(() => {
    if (!data) return []
    return [...data].sort((a, b) => {
      const aClosed = referralStep(a.status) === 'CLOSED' ? 1 : 0
      const bClosed = referralStep(b.status) === 'CLOSED' ? 1 : 0
      if (aClosed !== bClosed) return aClosed - bClosed
      const ua = normalizeResult(a.urgency)
      const ub = normalizeResult(b.urgency)
      const oa = ua ? RESULT_ORDER[ua] : 3
      const ob = ub ? RESULT_ORDER[ub] : 3
      if (oa !== ob) return oa - ob
      return String(b.createdAt).localeCompare(String(a.createdAt))
    })
  }, [data])

  return (
    <div className="space-y-5 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ScreenHead eyebrow={t('asha.title')} title={t('asha.referrals.title')} sub={t('asha.referrals.subtitle')} />
        <LangPill />
      </div>
      <SyncBanner />
      {loading ? <SkeletonList rows={3} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}
      {data && !loading ? (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('asha.referrals.title')}>
            {(['open', 'closed', 'all'] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn('sw-press min-h-12 rounded-full px-4 text-lg font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
                  filter === f ? 'bg-sw-lime text-sw-forest' : 'border border-sw-hairline bg-sw-card text-sw-muted')}
              >
                {f === 'open' ? t('asha.referrals.chain.sent') : f === 'closed' ? t('asha.referrals.chain.closed') : t('appt.all')}
              </button>
            ))}
          </div>
          {sorted.filter((r) => filter === 'all' || (filter === 'closed') === (referralStep(r.status) === 'CLOSED')).length > 0 ? (
          <div className="space-y-3">
            {sorted
              .filter((r) => filter === 'all' || (filter === 'closed') === (referralStep(r.status) === 'CLOSED'))
              .map((referral) => (
              <ReferralCard key={referral.id} referral={referral} />
            ))}
          </div>
          ) : (
          <EmptyBlock title={t('asha.referrals.empty')} body={t('asha.referrals.emptyBody')} />
          )}
        </>
      ) : null}
    </div>
  )
}
