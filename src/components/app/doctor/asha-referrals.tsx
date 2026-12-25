'use client'

// Doctor dashboard par ASHA referral queue (plan §3 laal chain):
// ASHA ne bheja case doctor ko turant dikhe, laal upar, status ek tap
// me aage badhe (Dekha → Lab → Dawai → Band) asal PATCH se. Chain ka
// har kadam ASHA ko "Mere referral" me dikhta hai.

import * as React from 'react'
import { Check, FlaskConical, HeartHandshake, Pill, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'
import { friendlyError } from '@/lib/friendly-error'
import { referralStep, signKeyForCode, type ReferralStep } from '@/components/app/asha/logic'
import {
  normalizeResult, RESULT_ORDER, type AshaReferral,
} from '@/components/app/asha/types'
import { ResultPill, formatDateTime } from '@/components/app/asha/ui'
import { SectionCard } from '@/components/design/section-card'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { useInFlightGuard } from './shared'

const NEXT_STEP: Partial<Record<ReferralStep, { status: string; labelKey: string; icon: React.ComponentType<{ className?: string }> }>> = {
  SENT: { status: 'SEEN', labelKey: 'asha.doctor.seen', icon: Check },
  SEEN: { status: 'LAB', labelKey: 'asha.doctor.lab', icon: FlaskConical },
  LAB: { status: 'DISPENSED', labelKey: 'asha.doctor.dispensed', icon: Pill },
  DISPENSED: { status: 'CLOSED', labelKey: 'asha.doctor.closed', icon: Check },
}

export function DoctorAshaReferrals({ onRedCount }: { onRedCount?: (n: number) => void } = {}) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const [items, setItems] = React.useState<AshaReferral[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const { confirm, confirmDialog } = useConfirm()
  const guard = useInFlightGuard()
  const [retrying, setRetrying] = React.useState(false)
  const [showHistory, setShowHistory] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setRetrying(true)
    try {
      const data = await api.get<unknown>('/doctor/asha-referrals')
      const list = Array.isArray(data)
        ? (data as AshaReferral[])
        : ((data as { items?: AshaReferral[] })?.items ?? [])
      setItems((list || []).filter(Boolean))
      setError(null)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      guard.release('load')
      setRetrying(false)
    }
  }, [guard])

  React.useEffect(() => { void load() }, [load])

  const advance = async (referral: AshaReferral) => {
    const next = NEXT_STEP[referralStep(referral.status)]
    if (!next || !guard.acquire(`ref:${referral.id}`)) return
    try {
      const ok = await confirm(
        t('fix3.referralConfirm', { step: t(next.labelKey) }),
        { confirmLabel: t(next.labelKey), destructive: next.status === 'CLOSED' },
      )
      if (!ok) return
      setBusyId(referral.id)
      await api.patch(`/doctor/asha-referrals/${encodeURIComponent(referral.id)}`, {
        status: next.status,
      })
      toast.success(t('asha.doctor.updated'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e) || t('asha.doctor.updateFailed'))
    } finally {
      guard.release(`ref:${referral.id}`)
      setBusyId(null)
    }
  }

  const closed = (items ?? []).filter((r) => referralStep(r.status) === 'CLOSED')
  const redCount = (items ?? []).filter(
    (r) => referralStep(r.status) !== 'CLOSED' && normalizeResult(r.urgency) === 'RED',
  ).length
  React.useEffect(() => { onRedCount?.(redCount) }, [redCount, onRedCount])

  const open = (items ?? [])
    .filter((r) => referralStep(r.status) !== 'CLOSED')
    .sort((a, b) => {
      const ua = normalizeResult(a.urgency)
      const ub = normalizeResult(b.urgency)
      const oa = ua ? RESULT_ORDER[ua] : 3
      const ob = ub ? RESULT_ORDER[ub] : 3
      if (oa !== ob) return oa - ob
      return String(a.createdAt).localeCompare(String(b.createdAt))
    })

  return (
    <SectionCard
      title={t('asha.doctor.queueTitle')}
      eyebrow={t('asha.title')}
    >
      {confirmDialog}
      {error ? (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-base font-semibold text-destructive">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            disabled={retrying}
            aria-busy={retrying || undefined}
            className="sw-press inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold text-sw-ink outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-50"
          >
            {t('common.retry')}
          </button>
        </div>
      ) : null}
      {items === null && !error ? (
        <div role="status" aria-busy="true" aria-label={t('common.loading')} className="space-y-2">
          <div className="sw-skeleton h-20 w-full rounded-card" aria-hidden />
          <div className="sw-skeleton h-20 w-full rounded-card" aria-hidden />
        </div>
      ) : open.length === 0 && closed.length === 0 ? (
        <p className="flex items-center gap-2 text-lg text-sw-muted">
          <HeartHandshake className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
          {t('asha.doctor.queueEmpty')}
        </p>
      ) : (
        <ul className="space-y-3">
          {open.map((referral) => {
            const step = referralStep(referral.status)
            const next = NEXT_STEP[step]
            const NextIcon = next?.icon
            return (
              <li
                key={referral.id}
                className={cn(
                  'rounded-card border p-4',
                  normalizeResult(referral.urgency) === 'RED'
                    ? 'border-destructive/50 bg-destructive/5'
                    : 'border-sw-hairline bg-sw-card',
                )}
              >
                <div className="flex min-w-0 flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-xl font-bold leading-tight text-sw-ink">
                      {referral.member?.name ?? '—'}
                    </p>
                    <p className="mt-0.5 text-base leading-snug text-sw-muted">
                      {referral.household?.headName ?? ''}
                      {referral.household?.village
                        ? ` · ${t('asha.doctor.fromVillage', { village: referral.household.village })}`
                        : ''}
                      {' · '}{formatDateTime(referral.createdAt, lang)}
                    </p>
                  </div>
                  <ResultPill result={referral.urgency} />
                </div>
                {referral.reason ? (
                  <p className="mt-2 break-words text-lg leading-snug text-sw-ink">{referral.reason}</p>
                ) : null}
                {Array.isArray(referral.signs) && referral.signs.length > 0 ? (
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-base leading-snug text-sw-muted">
                    <TriangleAlert className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
                    {referral.signs
                      .map((code) => (signKeyForCode(code) ? t(`asha.sign.${signKeyForCode(code)}`) : code))
                      .join(' · ')}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <span className="rounded-full bg-sw-sage px-3 py-1 text-base font-bold text-sw-forest dark:bg-sw-mint">
                    {t(`asha.referrals.chain.${step.toLowerCase()}`)}
                  </span>
                  {next && NextIcon ? (
                    <button
                      type="button"
                      disabled={busyId === referral.id}
                      onClick={() => void advance(referral)}
                      className="sw-press inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-5 text-lg font-bold text-sw-lime outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 disabled:opacity-50"
                    >
                      <NextIcon className="h-5 w-5" aria-hidden />
                      {busyId === referral.id ? t('common.loading') : t(next.labelKey)}
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {closed.length > 0 && (
        <div className="mt-4 border-t border-sw-hairline pt-4">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            className="sw-press inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold text-sw-ink outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {t('fix3.referralHistory')} ({closed.length})
          </button>
          {showHistory && (
            <ul className="mt-3 space-y-2">
              {closed.map((referral) => (
                <li key={referral.id} className="rounded-card border border-sw-hairline bg-sw-sage px-4 py-3">
                  <p className="text-base font-bold text-sw-ink">{referral.member?.name ?? '—'}</p>
                  <p className="text-base text-sw-muted">
                    {referral.reason || ''} · {formatDateTime(referral.createdAt, lang)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </SectionCard>
  )
}
