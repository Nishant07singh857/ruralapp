'use client'

// Screen 6 Visit form · Screen 7 Khatra jaanch · Screen 8 Referral bhejo.
// Ambulance 108/102 button sirf referral screen par hai (ASHA laal flow —
// aam emergency-chrome rule se alag, task ki spasht shart).

import * as React from 'react'
import { ArrowLeft, Check, PhoneCall, Send, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'
import {
  fetchHouseholds, isQueueableError, postDangerCheck, postReferral, postVisit,
  readMemberContext, readReferralDraft, stashReferralDraft,
  type MemberContext,
} from './asha-api'
import {
  evaluateDanger, signKeyForCode, signsForKind, visitTypeForKind, vitalsProblem,
} from './logic'
import { enqueue, newClientId } from './offline-queue'
import { memberKind, normalizeResult, type AshaResult } from './types'
import { kindLabelKey } from './home'
import {
  ClinicalNote, EmptyBlock, NumberField, PrimaryButton,
  ScreenHead, SecondaryButton, SyncBanner, YesNo,
} from './ui'

function useMemberFromParams(): { ctx: MemberContext | null; memberId?: string; kind: string } {
  const viewParams = useAppStore((s) => s.viewParams)
  const memberId = viewParams.memberId
  const stashed = React.useMemo(() => readMemberContext(memberId), [memberId])
  const [fetched, setFetched] = React.useState<MemberContext | null>(null)
  // Seedha link/refresh par stash khali hota hai — naam server se laao,
  // taaki screen par "सदस्य" ki jagah asal naam dikhe.
  React.useEffect(() => {
    if (stashed || !memberId) return
    let live = true
    fetchHouseholds('')
      .then((households) => {
        if (!live) return
        for (const h of households) {
          const m = h.members.find((x) => x.id === memberId)
          if (m) {
            setFetched({ memberId: m.id, name: m.name, kind: m.kind, householdId: h.id, householdHead: h.headName })
            return
          }
        }
      })
      .catch(() => {})
    return () => { live = false }
  }, [stashed, memberId])
  const ctx = stashed ?? fetched
  return { ctx, memberId, kind: ctx?.kind ?? viewParams.kind ?? 'OTHER' }
}

function NoMember() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  return (
    <div className="space-y-5 pb-4">
      <ScreenHead eyebrow={t('asha.title')} title={t('asha.visit.pickMember')} />
      <EmptyBlock title={t('asha.visit.pickMember')} body={t('asha.visit.pickMemberBody')} />
      <PrimaryButton onClick={() => setView('asha-village')}>{t('asha.village.title')}</PrimaryButton>
    </div>
  )
}

function MemberHead({ ctx, kind, title }: { ctx: MemberContext | null; kind: string; title: string }) {
  const t = useT()
  return (
    <ScreenHead
      eyebrow={t('asha.title')}
      title={title}
      sub={ctx
        ? `${ctx.name} · ${t(kindLabelKey(kind))}${ctx.householdHead ? ` · ${ctx.householdHead}` : ''}`
        : t(kindLabelKey(kind))}
    />
  )
}

function parseNum(value: string): number | undefined {
  const n = Number(value)
  return value.trim() !== '' && Number.isFinite(n) ? n : undefined
}

function VitalsFields({
  values, onChange,
}: {
  values: Record<'systolic' | 'diastolic' | 'tempC' | 'weightKg', string>
  onChange: (key: keyof typeof values, value: string) => void
}) {
  const t = useT()
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField label={t('asha.visit.bpSystolic')} value={values.systolic} onChange={(v) => onChange('systolic', v)} />
      <NumberField label={t('asha.visit.bpDiastolic')} value={values.diastolic} onChange={(v) => onChange('diastolic', v)} />
      <NumberField label={t('asha.visit.temp')} value={values.tempC} inputMode="decimal" step="0.1" onChange={(v) => onChange('tempC', v)} />
      <NumberField label={t('asha.visit.weight')} value={values.weightKg} inputMode="decimal" step="0.1" onChange={(v) => onChange('weightKg', v)} />
    </div>
  )
}

function vitalsFrom(values: Record<string, string>): {
  systolic?: number; diastolic?: number; tempC?: number; weightKg?: number
} {
  return {
    systolic: parseNum(values.systolic),
    diastolic: parseNum(values.diastolic),
    tempC: parseNum(values.tempC),
    weightKg: parseNum(values.weightKg),
  }
}

const RESULT_BANNER: Record<AshaResult, string> = {
  RED: 'bg-destructive text-white',
  YELLOW: 'bg-amber-400 text-amber-950',
  GREEN: 'bg-sw-forest text-sw-lime',
}

function ResultBanner({ result, offline }: { result: AshaResult; offline?: boolean }) {
  const t = useT()
  return (
    <div className={cn('rounded-sheet px-5 py-5 text-center shadow-lift', RESULT_BANNER[result])} role="status">
      <p className="text-3xl font-extrabold leading-tight">
        {t(`asha.danger.result${result === 'RED' ? 'Red' : result === 'YELLOW' ? 'Yellow' : 'Green'}`)}
      </p>
      <p className="mt-1 text-lg font-semibold leading-snug">
        {t(`asha.danger.next${result === 'RED' ? 'Red' : result === 'YELLOW' ? 'Yellow' : 'Green'}`)}
      </p>
      {offline ? <p className="mt-2 text-base font-medium opacity-90">{t('asha.danger.offlineNote')}</p> : null}
    </div>
  )
}

// --- Screen 6: Visit form ---------------------------------------------------

export function AshaVisit() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const { ctx, memberId, kind } = useMemberFromParams()
  const signs = signsForKind(kind)
  const [answers, setAnswers] = React.useState<Record<string, boolean>>({})
  const [vitals, setVitals] = React.useState({ systolic: '', diastolic: '', tempC: '', weightKg: '' })
  const [problem, setProblem] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [outcome, setOutcome] = React.useState<{
    result: AshaResult; visitId?: string; queued: boolean; yesSigns: string[]
  } | null>(null)

  if (!memberId) return <NoMember />

  const save = async () => {
    const v = vitalsFrom(vitals)
    const bad = vitalsProblem(v)
    if (bad) { setProblem(t(`asha.visit.${bad}`)); return }
    if (Object.keys(answers).length < signs.length) {
      setProblem(t('asha.visit.answerAll'))
      return
    }
    setProblem(null)
    setSaving(true)
    const yesSigns = signs.filter((s) => answers[s.code]).map((s) => s.code)
    const payload = {
      clientId: newClientId(),
      memberId,
      visitType: visitTypeForKind(memberKind(kind)),
      answers,
      systolic: v.systolic != null ? Math.round(v.systolic) : undefined,
      diastolic: v.diastolic != null ? Math.round(v.diastolic) : undefined,
      tempC: v.tempC,
      weightKg: v.weightKg,
      recordedAt: new Date().toISOString(),
    }
    try {
      const res = await postVisit(payload)
      setOutcome({
        result: normalizeResult(res.result) ?? 'GREEN',
        visitId: res.visitId, queued: false, yesSigns,
      })
      toast.success(t('asha.visit.saved'))
    } catch (error) {
      if (isQueueableError(error) || !navigator.onLine) {
        enqueue('visit', payload as unknown as Record<string, unknown>)
        const local = evaluateDanger({ kind, signs: yesSigns, vitals: v, highRisk: ctx?.highRisk })
        setOutcome({ result: local.result, queued: true, yesSigns })
        toast.success(t('asha.sync.savedOffline'))
      } else {
        setProblem(t('common.error'))
      }
    } finally {
      setSaving(false)
    }
  }

  const goReferral = () => {
    if (!outcome) return
    stashReferralDraft({
      memberId, visitId: outcome.visitId, signs: outcome.yesSigns,
      urgency: outcome.result,
    })
    setView('asha-referral-new', { memberId, kind })
  }

  return (
    <div className="space-y-5 pb-4">
      <MemberHead ctx={ctx} kind={kind} title={t('asha.visit.title')} />
      <SyncBanner />

      {outcome ? (
        <div className="space-y-4">
          <ResultBanner result={outcome.result} offline={outcome.queued} />
          {outcome.queued ? (
            <p className="text-lg font-semibold text-sw-ink">{t('asha.sync.savedOffline')}</p>
          ) : null}
          <ClinicalNote />
          {outcome.result !== 'GREEN' ? (
            <PrimaryButton onClick={goReferral} className="bg-destructive text-white">
              <Send className="h-6 w-6" aria-hidden />
              {t('asha.visit.referNow')}
            </PrimaryButton>
          ) : null}
          <SecondaryButton onClick={() => setView('asha-home')} className="min-h-14 w-full text-xl sm:w-auto">
            {t('asha.visit.doneHome')}
          </SecondaryButton>
        </div>
      ) : (
        <>
          <section aria-label={t('asha.visit.questions')} className="space-y-3">
            <h2 className="text-xl font-bold text-sw-ink">{t('asha.visit.questions')}</h2>
            {signs.map((sign) => (
              <div key={sign.code} className="rounded-card border border-sw-hairline bg-sw-card p-4">
                <p className="mb-3 text-xl font-bold leading-snug text-sw-ink">{t(`asha.sign.${sign.key}`)}</p>
                <YesNo
                  label={t(`asha.sign.${sign.key}`)}
                  value={sign.code in answers ? answers[sign.code] : null}
                  onChange={(v) => setAnswers({ ...answers, [sign.code]: v })}
                />
              </div>
            ))}
          </section>

          <section aria-label={t('asha.visit.vitalsTitle')} className="space-y-3">
            <h2 className="text-xl font-bold text-sw-ink">{t('asha.visit.vitalsTitle')}</h2>
            <VitalsFields
              values={vitals}
              onChange={(key, value) => setVitals({ ...vitals, [key]: value })}
            />
          </section>

          {problem ? <p role="alert" className="text-lg font-bold text-destructive">{problem}</p> : null}
          <PrimaryButton onClick={() => void save()} disabled={saving}>
            <Check className="h-6 w-6" aria-hidden />
            {saving ? t('asha.visit.saving') : t('asha.visit.save')}
          </PrimaryButton>
        </>
      )}
    </div>
  )
}

// --- Screen 7: Khatra jaanch ------------------------------------------------

export function AshaDanger() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const { ctx, memberId, kind } = useMemberFromParams()
  const signs = signsForKind(kind)
  const [step, setStep] = React.useState(0)
  const [answers, setAnswers] = React.useState<Record<string, boolean>>({})
  const [vitals, setVitals] = React.useState({ systolic: '', diastolic: '', tempC: '', weightKg: '' })
  const [problem, setProblem] = React.useState<string | null>(null)
  const [checking, setChecking] = React.useState(false)
  const [outcome, setOutcome] = React.useState<{ result: AshaResult; offline: boolean; yesSigns: string[] } | null>(null)

  if (!memberId) return <NoMember />

  const answer = (value: boolean) => {
    const sign = signs[step]
    setAnswers({ ...answers, [sign.code]: value })
    if (step + 1 < signs.length) setStep(step + 1)
    else setStep(signs.length) // naap wala kadam
  }

  const check = async () => {
    const v = vitalsFrom(vitals)
    const bad = vitalsProblem(v)
    if (bad) { setProblem(t(`asha.visit.${bad}`)); return }
    setProblem(null)
    setChecking(true)
    const yesSigns = signs.filter((s) => answers[s.code]).map((s) => s.code)
    try {
      const res = await postDangerCheck({
        kind: memberKind(kind) === 'OTHER' ? 'ADULT' : memberKind(kind), signs: yesSigns,
        systolic: v.systolic != null ? Math.round(v.systolic) : undefined,
        diastolic: v.diastolic != null ? Math.round(v.diastolic) : undefined,
        tempC: v.tempC, weightKg: v.weightKg,
        highRisk: ctx?.highRisk,
      })
      setOutcome({ result: normalizeResult(res.result) ?? 'GREEN', offline: false, yesSigns })
    } catch {
      // Offline jaanch: sthaniya niyam, UI me saaf likha hai ki ye
      // offline nateeja hai — doctor ka faisla aakhri.
      const local = evaluateDanger({ kind, signs: yesSigns, vitals: v, highRisk: ctx?.highRisk })
      setOutcome({ result: local.result, offline: true, yesSigns })
    } finally {
      setChecking(false)
    }
  }

  const goReferral = () => {
    if (!outcome) return
    stashReferralDraft({ memberId, signs: outcome.yesSigns, urgency: outcome.result })
    setView('asha-referral-new', { memberId, kind })
  }

  const totalSteps = signs.length + 1

  return (
    <div className="space-y-5 pb-4">
      <MemberHead ctx={ctx} kind={kind} title={t('asha.danger.title')} />
      <SyncBanner />

      {outcome ? (
        <div className="space-y-4">
          <ResultBanner result={outcome.result} offline={outcome.offline} />
          {outcome.yesSigns.length > 0 ? (
            <div className="rounded-card border border-sw-hairline bg-sw-card p-4">
              <h2 className="text-lg font-bold text-sw-ink">{t('asha.referral.signsTitle')}</h2>
              <ul className="mt-2 space-y-1">
                {outcome.yesSigns.map((code) => (
                  <li key={code} className="flex items-start gap-2 text-lg leading-snug text-sw-ink">
                    <TriangleAlert className="mt-1 h-5 w-5 shrink-0 text-destructive" aria-hidden />
                    {signKeyForCode(code) ? t(`asha.sign.${signKeyForCode(code)}`) : code}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <ClinicalNote />
          {outcome.result !== 'GREEN' ? (
            <PrimaryButton onClick={goReferral} className="bg-destructive text-white">
              <Send className="h-6 w-6" aria-hidden />
              {t('asha.danger.referNow')}
            </PrimaryButton>
          ) : null}
          <SecondaryButton onClick={() => setView('asha-home')} className="min-h-14 w-full text-xl sm:w-auto">
            {t('asha.danger.backHome')}
          </SecondaryButton>
        </div>
      ) : step < signs.length ? (
        <section aria-label={t('asha.danger.title')} className="space-y-4">
          <p className="text-lg font-bold text-sw-muted" role="status">
            {t('asha.danger.progress', { current: step + 1, total: totalSteps })}
          </p>
          <div className="h-3 overflow-hidden rounded-full bg-sw-sage" aria-hidden>
            <div
              className="h-full rounded-full bg-sw-lime transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${((step + 1) / totalSteps) * 100}%` }}
            />
          </div>
          <div className="rounded-sheet border border-sw-hairline bg-sw-card p-5 sm:p-6">
            <p className="text-[26px] font-extrabold leading-snug text-sw-ink sm:text-3xl">
              {t(`asha.sign.${signs[step].key}`)}
            </p>
            <div className="mt-5">
              <YesNo
                label={t(`asha.sign.${signs[step].key}`)}
                value={signs[step].code in answers ? answers[signs[step].code] : null}
                onChange={answer}
              />
            </div>
          </div>
          {step > 0 ? (
            <SecondaryButton onClick={() => setStep(step - 1)}>
              <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              {t('common.back')}
            </SecondaryButton>
          ) : (
            <p className="text-lg leading-snug text-sw-muted">{t('asha.danger.intro')}</p>
          )}
        </section>
      ) : (
        <section aria-label={t('asha.visit.vitalsTitle')} className="space-y-4">
          <p className="text-lg font-bold text-sw-muted" role="status">
            {t('asha.danger.progress', { current: totalSteps, total: totalSteps })}
          </p>
          <h2 className="text-2xl font-extrabold text-sw-ink">{t('asha.visit.vitalsTitle')}</h2>
          <VitalsFields
            values={vitals}
            onChange={(key, value) => setVitals({ ...vitals, [key]: value })}
          />
          {problem ? <p role="alert" className="text-lg font-bold text-destructive">{problem}</p> : null}
          <PrimaryButton onClick={() => void check()} disabled={checking}>
            {checking ? t('common.loading') : t('asha.danger.checkNow')}
          </PrimaryButton>
          <SecondaryButton onClick={() => setStep(signs.length - 1)}>
            <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            {t('common.back')}
          </SecondaryButton>
        </section>
      )}
    </div>
  )
}

// --- Screen 8: Referral bhejo ------------------------------------------------

export function AshaReferralNew() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const { ctx, memberId, kind } = useMemberFromParams()
  const draft = React.useMemo(() => readReferralDraft(memberId), [memberId])
  const [reason, setReason] = React.useState(draft?.reason ?? '')
  const [urgency, setUrgency] = React.useState<'RED' | 'YELLOW'>(
    normalizeResult(draft?.urgency) === 'YELLOW' ? 'YELLOW' : 'RED',
  )
  const [sending, setSending] = React.useState(false)
  const [sent, setSent] = React.useState<'online' | 'queued' | null>(null)
  const [problem, setProblem] = React.useState<string | null>(null)
  const signs = draft?.signs ?? []

  if (!memberId) return <NoMember />

  const send = async () => {
    setSending(true)
    setProblem(null)
    const payload = {
      clientId: newClientId(),
      memberId,
      visitId: draft?.visitId,
      reason: reason.trim() || signs.join(', ') || t('asha.referral.defaultReason'),
      signs,
      urgency,
    }
    try {
      await postReferral(payload)
      setSent('online')
      toast.success(t('asha.referral.sent'))
    } catch (error) {
      if (isQueueableError(error) || !navigator.onLine) {
        enqueue('referral', payload as unknown as Record<string, unknown>)
        setSent('queued')
        toast.success(t('asha.sync.savedOffline'))
      } else {
        setProblem(t('common.error'))
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-5 pb-4">
      <MemberHead ctx={ctx} kind={kind} title={t('asha.referral.title')} />
      <SyncBanner />

      {sent ? (
        <div className="space-y-4">
          <div className="rounded-sheet bg-sw-forest px-5 py-5 text-center text-sw-lime shadow-lift" role="status">
            <Check className="mx-auto h-10 w-10" aria-hidden />
            <p className="mt-2 text-2xl font-extrabold leading-tight">
              {sent === 'online' ? t('asha.referral.sent') : t('asha.sync.savedOffline')}
            </p>
            <p className="mt-1 text-lg leading-snug text-sw-cream/90">{t('asha.referral.sentBody')}</p>
          </div>
          <PrimaryButton onClick={() => setView('asha-referrals')}>
            {t('asha.referrals.title')}
          </PrimaryButton>
          <SecondaryButton onClick={() => setView('asha-home')} className="min-h-14 w-full text-xl sm:w-auto">
            {t('asha.danger.backHome')}
          </SecondaryButton>
        </div>
      ) : (
        <>
          <section className="rounded-card border border-sw-hairline bg-sw-card p-4">
            <h2 className="text-lg font-bold text-sw-muted">{t('asha.referral.who')}</h2>
            <p className="mt-1 break-words text-2xl font-extrabold leading-tight text-sw-ink">
              {ctx?.name ?? t(kindLabelKey(kind))}
            </p>
            <p className="text-base text-sw-muted">
              {t(kindLabelKey(kind))}
              {ctx?.householdHead ? ` · ${ctx.householdHead}` : ''}
            </p>
            {signs.length > 0 ? (
              <>
                <h3 className="mt-4 text-lg font-bold text-sw-muted">{t('asha.referral.signsTitle')}</h3>
                <ul className="mt-1 space-y-1">
                  {signs.map((code) => (
                    <li key={code} className="flex items-start gap-2 text-lg leading-snug text-sw-ink">
                      <TriangleAlert className="mt-1 h-5 w-5 shrink-0 text-destructive" aria-hidden />
                      {signKeyForCode(code) ? t(`asha.sign.${signKeyForCode(code)}`) : code}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-3 text-lg text-sw-muted">{t('asha.referral.noSigns')}</p>
            )}
          </section>

          <section aria-label={t('asha.referral.urgency')} className="space-y-2">
            <h2 className="text-xl font-bold text-sw-ink">{t('asha.referral.urgency')}</h2>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('asha.referral.urgency')}>
              {(['RED', 'YELLOW'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={urgency === level}
                  onClick={() => setUrgency(level)}
                  className={cn(
                    'sw-press min-h-14 rounded-card px-2 text-lg font-extrabold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60',
                    urgency === level
                      ? RESULT_BANNER[level]
                      : 'border border-sw-hairline bg-sw-card text-sw-muted',
                  )}
                >
                  {t(`asha.result.${level.toLowerCase()}`)}
                </button>
              ))}
            </div>
          </section>

          <label className="block">
            <span className="mb-1.5 block text-lg font-semibold text-sw-ink">{t('asha.referral.why')}</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('asha.referral.reasonPlaceholder')}
              rows={3}
              className="w-full rounded-card border border-sw-hairline bg-sw-card px-4 py-3 text-xl text-sw-ink outline-none placeholder:text-sw-muted focus:border-sw-olive focus:ring-[3px] focus:ring-sw-olive/40"
            />
          </label>

          {/* Ambulance — sirf is laal-flow screen par (task shart). */}
          <section aria-label={t('asha.referral.ambulance')} className="space-y-2">
            <h2 className="text-xl font-bold text-sw-ink">{t('asha.referral.ambulance')}</h2>
            <div className="grid grid-cols-2 gap-3">
              <a
                href="tel:108"
                className="sw-press flex min-h-16 items-center justify-center gap-2 rounded-card bg-destructive px-4 text-2xl font-extrabold text-white shadow-lift outline-none focus-visible:ring-[3px] focus-visible:ring-destructive/50"
              >
                <PhoneCall className="h-7 w-7" aria-hidden />
                {t('asha.referral.call108')}
              </a>
              <a
                href="tel:102"
                className="sw-press flex min-h-16 items-center justify-center gap-2 rounded-card border-2 border-destructive bg-sw-card px-4 text-2xl font-extrabold text-destructive outline-none focus-visible:ring-[3px] focus-visible:ring-destructive/50"
              >
                <PhoneCall className="h-7 w-7" aria-hidden />
                {t('asha.referral.call102')}
              </a>
            </div>
          </section>

          {problem ? <p role="alert" className="text-lg font-bold text-destructive">{problem}</p> : null}
          <PrimaryButton onClick={() => void send()} disabled={sending} className="bg-destructive text-white">
            <Send className="h-6 w-6" aria-hidden />
            {sending ? t('asha.referral.sending') : t('asha.referral.send')}
          </PrimaryButton>
        </>
      )}
    </div>
  )
}
