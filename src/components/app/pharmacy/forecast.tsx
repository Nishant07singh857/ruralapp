'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  TrendingUp, Loader2, Sparkles, ArrowLeft, AlertTriangle, Package, RefreshCw, RotateCw,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState,
} from '@/components/app/common/states'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'
import { ROLES } from '@/lib/constants';
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'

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
  const [result, setResult] = React.useState<ForecastResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [generatedAt, setGeneratedAt] = React.useState<string | null>(null)

  const generate = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.post<ForecastResult>('/ai/demand-forecast', {})
      setResult(data)
      setGeneratedAt(new Date().toLocaleString())
      if (data.error) toast.message(t('pro3.pharm.forecastFallbackToast'))
      else toast.success(t('pro3.pharm.forecastGenerated'))
    } catch (e: any) {
      setError(e.message || t('pro3.pharm.forecastFailed'))
      toast.error(e.message || t('pro3.pharm.forecastFailed'))
    } finally {
      setLoading(false)
    }
  }, [])

  // Auto-generate on mount if user is a pharmacy user (admin must click)
  React.useEffect(() => {
    if (session?.role && session.role !== ROLES.ADMIN && session.pharmacyId) {
      generate()
    }
  }, [session?.role, session?.pharmacyId, generate])

  const counts = React.useMemo(() => {
    const map: Record<Recommendation, number> = { RESTOCK_URGENT: 0, RESTOCK_SOON: 0, OK: 0, OVERSTOCK: 0 }
    for (const f of result?.forecasts || []) map[f.recommendation] = (map[f.recommendation] || 0) + 1
    return map
  }, [result])

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex min-w-0 items-start gap-2">
          <Button variant="outline" size="icon-sm" className="rounded-full" onClick={() => setView('ph-dashboard')} aria-label={t('common.back')}>
            <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
          </Button>
          <div>
            <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.forecastEyebrow')}</Eyebrow>
            <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              {t('ai.forecast.title')} <span className="text-sw-olive">{t('pro3.pharm.forecastAccent')}</span>
            </h1>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">{t('ai.forecast.subtitle')}</p>
          </div>
        </div>
        <ArrowButton onClick={generate} disabled={loading}>
          {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <RotateCw className="h-5 w-5" aria-hidden />}
          {loading ? t('ai.forecast.generating') : t('ai.forecast.generate')}
        </ArrowButton>
      </div>

      <Alert className="rounded-[22px] border-sw-lime bg-sw-mint p-5 text-sw-forest">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle className="text-lg font-bold">{t('ai.disclaimer')}</AlertTitle>
        <AlertDescription className="text-base leading-relaxed">{t('ai.forecast.disclaimer')}</AlertDescription>
      </Alert>

      {loading && !result && <LoadingState message={t('ai.forecast.generating')} />}

      {error && !loading && (
        <ErrorState message={error} onRetry={generate} />
      )}

      {result && !loading && result.forecasts.length === 0 && (
        <EmptyState
          icon={Package}
          title={t('ai.forecast.title')}
          message={t('ai.forecast.empty')}
          actionLabel={t('common.retry')}
          onAction={generate}
        />
      )}

      {result && result.forecasts.length > 0 && (
        <div className="space-y-4">
          {/* Stat tiles */}
          <div className="overflow-hidden rounded-[22px] border border-sw-hairline bg-sw-card"><div className="grid grid-cols-2 gap-px bg-sw-hairline sm:grid-cols-4">
            {(Object.keys(RECO_STYLE) as Recommendation[]).map((rec) => (
              <div key={rec} className="min-w-0 space-y-1 bg-sw-card p-4">
                  <div className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                    <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${rec === 'RESTOCK_URGENT' ? 'bg-destructive' : rec === 'RESTOCK_SOON' ? 'bg-warning' : rec === 'OK' ? 'bg-sw-forest' : 'bg-sw-muted'}`} />
                    {t(RECO_STYLE[rec].label)}
                  </div>
                  <div className="text-[28px] font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{counts[rec] || 0}</div>
                </div>
            ))}
          </div></div>

          {/* AI narrative */}
          {result.narrative && (
            <Card className="rounded-[22px] border-sw-lime bg-sw-mint shadow-none">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                  <Sparkles className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                  {t('ai.forecast.narrative')}
                </div>
                <div className="text-lg leading-relaxed text-sw-forest">{result.narrative}</div>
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
              </CardContent>
            </Card>
          )}

          {/* Ledger rows — same list on phone, tablet and laptop */}
          <ul className="grid gap-3 lg:grid-cols-2">
            {result.forecasts.map((f) => {
              const style = RECO_STYLE[f.recommendation]
              return (
                <li key={f.medicineId || f.medicineName} className={`rounded-[22px] border border-sw-hairline p-5 ${style.cell}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 text-lg font-bold text-sw-forest">{f.medicineName}</div>
                    <Badge variant="outline" className={`rounded-full px-3 py-1 text-[13px] font-extrabold ${style.color}`}>
                      {t(style.label)}
                    </Badge>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-8 gap-y-2 border-t border-sw-hairline pt-4">
                    <div>
                      <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('ai.forecast.stock')}</div>
                      <div className="text-[28px] font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{f.currentStock}</div>
                    </div>
                    <div>
                      <div className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('ai.forecast.predicted')}</div>
                      <div className="text-[28px] font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{f.predictedDemand}</div>
                    </div>
                  </div>
                  {f.reason && <p className="mt-3 text-base leading-relaxed text-sw-muted">{f.reason}</p>}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {!result && !loading && !error && (
        <EmptyState
          icon={TrendingUp}
          title={t('ai.forecast.title')}
          message={t('ai.forecast.subtitle')}
          actionLabel={t('ai.forecast.generate')}
          onAction={generate}
        />
      )}
    </div>
  )
}
