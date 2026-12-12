'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  TrendingUp, Loader2, Sparkles, ArrowLeft, AlertTriangle, Package, RefreshCw, RotateCw,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState,
} from '@/components/app/common/states'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'
import { ROLES } from '@/lib/constants';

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
  RESTOCK_URGENT: { color: 'bg-rose-100 text-rose-800 border-rose-200', label: 'ai.forecast.recommendation.RESTOCK_URGENT', cell: 'bg-rose-50/40' },
  RESTOCK_SOON:   { color: 'bg-amber-100 text-amber-800 border-amber-200', label: 'ai.forecast.recommendation.RESTOCK_SOON',   cell: 'bg-amber-50/40' },
  OK:             { color: 'bg-emerald-100 text-emerald-800 border-emerald-200', label: 'ai.forecast.recommendation.OK',         cell: 'bg-emerald-50/40' },
  OVERSTOCK:      { color: 'bg-zinc-100 text-zinc-700 border-zinc-200',          label: 'ai.forecast.recommendation.OVERSTOCK',  cell: 'bg-zinc-50/40' },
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
      if (data.error) toast.message('AI was unavailable — showing a rule-based fallback forecast.')
      else toast.success('Forecast generated.')
    } catch (e: any) {
      setError(e.message || 'Forecast failed')
      toast.error(e.message || 'Forecast failed')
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
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => setView('ph-dashboard')} aria-label={t('common.back')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-primary" />
              {t('ai.forecast.title')}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">{t('ai.forecast.subtitle')}</p>
          </div>
        </div>
        <Button onClick={generate} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
          {loading ? t('ai.forecast.generating') : t('ai.forecast.generate')}
        </Button>
      </div>

      <Alert className="border-amber-200 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle className="text-sm font-semibold">{t('ai.disclaimer')}</AlertTitle>
        <AlertDescription className="text-xs">{t('ai.forecast.disclaimer')}</AlertDescription>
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
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(Object.keys(RECO_STYLE) as Recommendation[]).map((rec) => (
              <Card key={rec} className="overflow-hidden">
                <CardContent className="p-4 space-y-1">
                  <div className="text-xs text-muted-foreground">{t(RECO_STYLE[rec].label)}</div>
                  <div className="text-2xl font-semibold tabular-nums">{counts[rec] || 0}</div>
                  <div className={`inline-block text-[10px] rounded px-1.5 py-0.5 border ${RECO_STYLE[rec].color}`}>{rec}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* AI narrative */}
          {result.narrative && (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  {t('ai.forecast.narrative')}
                </div>
                <div className="text-sm">{result.narrative}</div>
                {generatedAt && (
                  <div className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
                    <RefreshCw className="h-3 w-3" />
                    Generated {generatedAt}
                  </div>
                )}
                {result.error && (
                  <div className="text-[11px] text-amber-700 mt-1">
                    Fallback reason: {result.error}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Table (desktop) / cards (mobile) */}
          {/* Mobile cards */}
          <div className="md:hidden space-y-2">
            {result.forecasts.map((f) => {
              const style = RECO_STYLE[f.recommendation]
              return (
                <Card key={f.medicineId || f.medicineName} className={`overflow-hidden ${style.cell}`}>
                  <CardContent className="p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-sm truncate">{f.medicineName}</div>
                      <Badge variant="outline" className={`text-[10px] ${style.color}`}>
                        {t(style.label)}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{t('ai.forecast.stock')}: <span className="font-medium text-foreground tabular-nums">{f.currentStock}</span></span>
                      <span className="text-muted-foreground">{t('ai.forecast.predicted')}: <span className="font-medium text-foreground tabular-nums">{f.predictedDemand}</span></span>
                    </div>
                    {f.reason && <div className="text-[11px] text-muted-foreground line-clamp-2">{f.reason}</div>}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[28%]">{t('ai.forecast.medicine')}</TableHead>
                  <TableHead className="text-right">{t('ai.forecast.stock')}</TableHead>
                  <TableHead className="text-right">{t('ai.forecast.predicted')}</TableHead>
                  <TableHead>{t('ai.forecast.recommendation')}</TableHead>
                  <TableHead>{t('ai.forecast.reason')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.forecasts.map((f) => {
                  const style = RECO_STYLE[f.recommendation]
                  return (
                    <TableRow key={f.medicineId || f.medicineName} className={style.cell}>
                      <TableCell className="font-medium text-sm">{f.medicineName}</TableCell>
                      <TableCell className="text-right tabular-nums">{f.currentStock}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{f.predictedDemand}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={`text-[11px] ${style.color}`}>{t(style.label)}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{f.reason}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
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
