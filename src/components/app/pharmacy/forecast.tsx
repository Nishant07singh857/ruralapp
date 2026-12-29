'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  TrendingUp,
  Loader2,
  AlertTriangle,
  RefreshCw,
  RotateCw,
} from 'lucide-react'
import { ErrorState } from '@/components/app/common/states'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'
import { ROLES } from '@/lib/constants';
import {
  EmptyArt, PanelHead, ProgressRing, Segmented, SkeletonRows, StatHero, fmtDateTime, rise,
} from './ui'
import { ArrowButton } from '@/components/design/arrow-button'
import { friendlyError } from '@/lib/friendly-error'
import { useInFlightGuard } from './pharmacy-utils'
import { BackButton } from '@/components/design/back-button'

type Recommendation = 'RESTOCK_URGENT' | 'RESTOCK_SOON' | 'OK' | 'OVERSTOCK'

interface ForecastRow {
  medicineId: string
  medicineName: string
  currentStock: number
  predictedDemand: number
  recommendation: Recommendation
  reason: string
}

interface ForecastResult {
  narrative: string
  forecasts: ForecastRow[]
  error?: string
  basis?: { historyDays: number; horizonDays: number; orderLines: number }
}

const RECO_STYLE: Record<Recommendation, { color: string; label: string; cell: string }> = {
  RESTOCK_URGENT: { color: 'bg-destructive/10 text-destructive border-destructive/40', label: 'ai.forecast.recommendation.RESTOCK_URGENT', cell: 'bg-destructive/5' },
  RESTOCK_SOON:   { color: 'bg-sw-lime text-sw-forest border-transparent', label: 'ai.forecast.recommendation.RESTOCK_SOON',   cell: 'bg-sw-card' },
  OK:             { color: 'bg-sw-forest text-sw-cream border-transparent', label: 'ai.forecast.recommendation.OK',         cell: 'bg-sw-card' },
  OVERSTOCK:      { color: 'bg-sw-sage text-sw-forest border-sw-hairline',          label: 'ai.forecast.recommendation.OVERSTOCK',  cell: 'bg-sw-sage' },
}

export function PhForecastView() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const [loading, setLoading] = React.useState(false)
  const guard = useInFlightGuard()
  const [result, setResult] = React.useState<ForecastResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [needsUpgrade, setNeedsUpgrade] = React.useState(false)
  const [generatedAt, setGeneratedAt] = React.useState<string | null>(null)
  const [fromCache, setFromCache] = React.useState(false)
  const [recoFilter, setRecoFilter] = React.useState<'all' | Recommendation>('all')

  const generate = React.useCallback(async () => {
    if (!guard.acquire('forecast')) return
    setLoading(true)
    setError(null)
    setNeedsUpgrade(false)
    try {
      const data = await api.post<ForecastResult>('/ai/demand-forecast', {})
      setResult({ ...data, forecasts: data.forecasts ?? [] })
      setFromCache(false)
      const nowLabel = fmtDateTime(new Date())
      setGeneratedAt(nowLabel)
      try {
        sessionStorage.setItem(`swasth-forecast-${session?.pharmacyId || 'x'}`, JSON.stringify({ data, at: nowLabel, day: new Date().toDateString() }))
      } catch {}
      if (data.error) toast.message(t('pro3.pharm.forecastFallbackToast'))
      else toast.success(t('pro3.pharm.forecastGenerated'))
    } catch (e: any) {
      // 402 = plan gate: show the honest upgrade state below with a
      // path to Subscription — Retry would fail forever (live audit).
      if (e?.status === 402 || e?.code === 'PLAN_UPGRADE_REQUIRED') {
        setNeedsUpgrade(true)
        return
      }
      // ErrorState below carries the message + Retry; a toast on top
      // duplicated it (forecast screenshot).
      setError(friendlyError(e, t('pro3.pharm.forecastFailed')))
    } finally {
      setLoading(false); guard.release('forecast')
    }
  }, [guard])

  // Show today's saved forecast first (no fresh AI call every open);
  // generate only when there is none for today.
  React.useEffect(() => {
    if (!(session?.role && session.role !== ROLES.ADMIN && session.pharmacyId)) return
    try {
      const raw = sessionStorage.getItem(`swasth-forecast-${session.pharmacyId}`)
      if (raw) {
        const saved = JSON.parse(raw)
        if (saved.day === new Date().toDateString() && saved.data?.forecasts) {
          setResult(saved.data)
          setGeneratedAt(saved.at)
          setFromCache(true)
          return
        }
      }
    } catch {}
    generate()
  }, [session?.role, session?.pharmacyId, generate])

  const counts = React.useMemo(() => {
    const map: Record<Recommendation, number> = { RESTOCK_URGENT: 0, RESTOCK_SOON: 0, OK: 0, OVERSTOCK: 0 }
    for (const f of result?.forecasts || []) map[f.recommendation] = (map[f.recommendation] || 0) + 1
    return map
  }, [result])

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.forecastEyebrow')}
        title={t('ai.forecast.title')}
        accent={t('pro3.pharm.forecastAccent')}
        sub={t('ai.forecast.subtitle')}
        actions={
          <>
            <BackButton onClick={() => setView('ph-dashboard')}>{t('common.back')}</BackButton>
            <ArrowButton onClick={generate} disabled={loading}>
              {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <RotateCw className="h-5 w-5" aria-hidden />}
              {loading ? t('ai.forecast.generating') : t('ai.forecast.generate')}
            </ArrowButton>
          </>
        }
      />

      <Alert className="ph-rowcard rounded-[20px] border-sw-lime bg-sw-mint p-5 text-sw-forest">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle className="line-clamp-none text-lg font-bold leading-snug">{t('ai.disclaimer')}</AlertTitle>
        <AlertDescription className="text-base leading-relaxed">{t('ai.forecast.disclaimer')}</AlertDescription>
      </Alert>

      {loading && !result && <SkeletonRows label={t('ai.forecast.generating')} />}

      {needsUpgrade && !loading && (
        <EmptyArt
          kind="forecast"
          title={t('pro3.pharm.forecastUpgradeTitle')}
          sub={t('pro3.pharm.forecastUpgradeSub')}
          action={<ArrowButton onClick={() => setView('ph-subscription')}>{t('pro3.pharm.forecastUpgradeCta')}</ArrowButton>}
        />
      )}

      {error && !loading && (
        <ErrorState message={error} onRetry={generate} />
      )}

      {result && !loading && result.forecasts.length === 0 && (
        <EmptyArt kind="forecast" title={t('ai.forecast.title')} sub={t('ai.forecast.empty')}
          action={<ArrowButton onClick={generate} disabled={loading} aria-busy={loading || undefined}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}{t('common.retry')}</ArrowButton>} />
      )}

      {result && result.forecasts.length > 0 && (
        <div className="min-w-0 space-y-6">
          <div className="grid gap-3 lg:grid-cols-3">
            <div {...rise(0)}>
              <StatHero
                tone={counts.RESTOCK_URGENT > 0 ? 'danger' : 'mint'}
                icon={<TrendingUp className="h-5 w-5" aria-hidden />}
                label={t(RECO_STYLE.RESTOCK_URGENT.label)}
                value={counts.RESTOCK_URGENT}
                sub={t('pharmv6.forecast.urgentHint')}
                delta={counts.RESTOCK_SOON > 0 ? t('pharmv6.forecast.soonCount', { n: counts.RESTOCK_SOON }) : undefined}
              />
            </div>
            <div {...rise(1)} className="ph-toolbar ph-rowcard rounded-[20px] border border-sw-hairline bg-sw-card p-4 lg:col-span-2">
              <Segmented
                className="ph-tabs"
                value={recoFilter}
                onChange={(v) => setRecoFilter(v as typeof recoFilter)}
                options={[
                  { value: 'all', label: t('pro3.pharm.filterAll'), badge: result.forecasts.length },
                  ...(['RESTOCK_URGENT', 'RESTOCK_SOON', 'OK'] as Recommendation[]).map((rec) => ({
                    value: rec,
                    label: t(RECO_STYLE[rec].label),
                    badge: counts[rec] || 0,
                  })),
                ]}
              />
            </div>
          </div>

          {/* AI narrative */}
          {result.narrative && (
            <Card className="rounded-[20px] border-sw-lime bg-sw-mint shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
              <CardContent className="p-5 sm:p-6 space-y-1">
                <div className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                  <TrendingUp className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                  {t('ai.forecast.narrative')}
                </div>
                <div className="text-base leading-relaxed text-sw-forest">{result.narrative}</div>
                {generatedAt && (
                  <div className="text-sm text-sw-muted mt-1 flex items-center gap-1">
                    <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />
                    {t('pro3.pharm.generatedAt', { date: generatedAt })}
                  </div>
                )}
                {result.error && (
                  <div className="text-sm text-sw-forest mt-1">
                    {t('pro3.pharm.fallbackReason', { reason: result.error })}
                  </div>
                )}
                {fromCache && generatedAt && (
                  <div className="text-sm font-semibold text-sw-forest mt-1">{t('fix3.forecastCached', { date: generatedAt })}</div>
                )}
                {result.basis && (
                  <p className="mt-2 text-base leading-relaxed text-sw-muted">
                    {t('fix3.forecastBasis', { days: result.basis.historyDays, orders: result.basis.orderLines, horizon: result.basis.horizonDays })}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Ledger rows — same list on phone, tablet and laptop */}
          <div className="ph-listhead" aria-live="polite">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-sw-forest" />
            <span className="ph-listhead-title text-sw-forest">{t('ai.forecast.title')}</span>
            <span className="ph-listhead-count bg-sw-mint text-sw-forest">{result.forecasts.filter((f) => recoFilter === 'all' || f.recommendation === recoFilter).length}</span>
          </div>
          <ul className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {result.forecasts.filter((f) => recoFilter === 'all' || f.recommendation === recoFilter).map((f, idx) => {
              const style = RECO_STYLE[f.recommendation]
              return (
                <li key={f.medicineId || f.medicineName} style={rise(idx).style} className={`ph-rowcard motion-safe:animate-slide-up-fade rounded-[20px] border border-sw-hairline p-5 ${style.cell}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 text-lg font-semibold text-sw-forest">{f.medicineName}</div>
                    <Badge variant="outline" className={`rounded-full px-3 py-1 text-sm font-bold ${style.color}`}>
                      {t(style.label)}
                    </Badge>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-sw-hairline pt-4">
                    <ProgressRing
                      value={f.predictedDemand > 0 ? Math.min(100, Math.round((f.currentStock / f.predictedDemand) * 100)) : 100}
                      size={64}
                      label={`${f.predictedDemand > 0 ? Math.min(100, Math.round((f.currentStock / f.predictedDemand) * 100)) : 100}%`}
                      sub={t('pharmv6.forecast.coverage')}
                    />
                    <div>
                      <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('ai.forecast.stock')}</div>
                      <div className="text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{f.currentStock}</div>
                    </div>
                    <div>
                      <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('ai.forecast.predicted')}</div>
                      <div className="text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{f.predictedDemand}</div>
                    </div>
                    {f.predictedDemand > f.currentStock && (
                      <div>
                        <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pharmv6.forecast.gap')}</div>
                        <div className="text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] text-destructive">
                          {t('pharmv6.forecast.shortBy', { n: f.predictedDemand - f.currentStock })}
                        </div>
                      </div>
                    )}
                  </div>
                  <div role="img" aria-label={`${t('pharmv6.forecast.coverage')} ${f.predictedDemand > 0 ? Math.min(100, Math.round((f.currentStock / f.predictedDemand) * 100)) : 100}%`} className="ph-thinbar mt-3 overflow-hidden rounded-full bg-sw-mint">
                    <div className="h-full rounded-full bg-sw-forest transition-[width] duration-250 ease-out motion-reduce:transition-none" style={{ width: `${f.predictedDemand > 0 ? Math.min(100, Math.round((f.currentStock / f.predictedDemand) * 100)) : 100}%` }} />
                  </div>
                  {f.reason && <p className="ph-desc mt-2">{f.reason}</p>}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {!result && !loading && !error && !needsUpgrade && (
        <EmptyArt kind="forecast" title={t('ai.forecast.title')} sub={t('ai.forecast.subtitle')}
          action={<ArrowButton onClick={generate} disabled={loading} aria-busy={loading || undefined}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}{loading ? t('ai.forecast.generating') : t('ai.forecast.generate')}</ArrowButton>} />
      )}
    </div>
  )
}
