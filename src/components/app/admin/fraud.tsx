'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, RowList, SkeletonRows, KpiGrid, AgePill, BarRow, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { Segmented } from '@/components/design/segmented'
import { RichRow } from '@/components/design/rich-row'
import { ProgressRing } from '@/components/design/progress-ring'
import { EmptyArt } from '@/components/design/empty-art'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  ShieldAlert, RefreshCw, ShoppingBag, Store, FileText, CreditCard, User, Search,
  ChevronRight, AlertTriangle, ShieldCheck,
} from 'lucide-react'
import { ErrorState, Freshness } from '@/components/app/common/states'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtNumber } from '@/components/app/common/format-date'

type SignalType = 'ORDER' | 'PHARMACY' | 'PRESCRIPTION' | 'PAYMENT' | 'ACCOUNT'
type Severity = 'HIGH' | 'MEDIUM' | 'LOW'

interface Signal {
  type: SignalType
  severity: Severity
  target: string
  targetType: string
  targetId: string
  value: string
  details: Record<string, any>
  createdAt: string
}

interface Summary {
  total: number
  high: number
  medium: number
  low: number
  byType: Record<SignalType, number>
}

const TYPE_META: Record<SignalType, { icon: React.ComponentType<{ className?: string }>; labelKey: string; color: string; navigate: (s: Signal) => [string, Record<string, string>?] | null }> = {
  ORDER: { icon: ShoppingBag, labelKey: 'admin4.fraud.typeOrders', color: 'bg-sw-mint text-sw-forest', navigate: (s) => ['admin-orders', { id: s.targetId, q: s.target }] },
  PHARMACY: { icon: Store, labelKey: 'admin4.fraud.typePharmacies', color: 'bg-sw-mint text-sw-forest', navigate: (s) => ['admin-pharmacies', { id: s.targetId, q: s.target }] },
  PRESCRIPTION: { icon: FileText, labelKey: 'admin4.fraud.typePrescriptions', color: 'bg-sw-mint text-sw-forest', navigate: (s) => ['admin-audit', { q: s.targetId }] },
  PAYMENT: { icon: CreditCard, labelKey: 'admin4.fraud.typePayments', color: 'bg-destructive/10 text-destructive', navigate: (s) => ['admin-orders', { id: s.targetId, q: s.target }] },
  ACCOUNT: { icon: User, labelKey: 'admin4.fraud.typeAccounts', color: 'bg-sw-sage text-sw-forest', navigate: (s) => ['admin-users', { id: s.targetId, q: s.target }] },
}

const SEVERITY_META: Record<Severity, { labelKey: string; cls: string }> = {
  HIGH: { labelKey: 'admin4.fraud.sevHigh', cls: 'bg-destructive/10 text-destructive border-destructive/40' },
  MEDIUM: { labelKey: 'admin4.fraud.sevMedium', cls: 'bg-sw-lime text-sw-forest-deep border-transparent' },
  LOW: { labelKey: 'admin4.fraud.sevLow', cls: 'bg-sw-sage text-sw-forest border-sw-hairline' },
}

export function AdminFraudView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [signals, setSignals] = React.useState<Signal[]>([])
  const [summary, setSummary] = React.useState<Summary | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [typeFilter, setTypeFilter] = React.useState<'ALL' | SignalType>('ALL')
  const [sevFilter, setSevFilter] = React.useState<'ALL' | Severity>('ALL')
  const [search, setSearch] = React.useState('')
  const [detail, setDetail] = React.useState<Signal | null>(null)
  const [visible, setVisible] = React.useState(50)
  const loadRef = React.useRef(false)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ signals: Signal[]; summary: Summary }>('/admin/fraud')
      const rows = safeArr<Signal>(data?.signals).filter(Boolean).map((x) => ({
        ...x,
        type: (TYPE_META[x.type] ? x.type : 'ACCOUNT') as SignalType,
        severity: (SEVERITY_META[x.severity] ? x.severity : 'LOW') as Severity,
        target: x.target || '—', value: x.value || '—', targetId: x.targetId || '',
        details: x.details && typeof x.details === 'object' ? x.details : {},
      }))
      setSignals(rows)
      // Derive the summary from the rows when the API omits it — never 0s
      // next to a non-empty list.
      const byType = { ORDER: 0, PHARMACY: 0, PRESCRIPTION: 0, PAYMENT: 0, ACCOUNT: 0 } as Record<SignalType, number>
      for (const r of rows) byType[r.type] += 1
      setSummary(data?.summary ? {
        total: safeNum(data.summary.total, rows.length),
        high: safeNum(data.summary.high), medium: safeNum(data.summary.medium), low: safeNum(data.summary.low),
        byType: { ...byType, ...Object.fromEntries(Object.entries(data.summary.byType ?? {}).map(([k, v]) => [k, safeNum(v)])) } as Record<SignalType, number>,
      } : {
        total: rows.length,
        high: rows.filter((r) => r.severity === 'HIGH').length,
        medium: rows.filter((r) => r.severity === 'MEDIUM').length,
        low: rows.filter((r) => r.severity === 'LOW').length,
        byType,
      })
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = [...signals].sort((a, b) => {
    const rank = (x: Signal) => x.severity === 'HIGH' ? 0 : x.severity === 'MEDIUM' ? 1 : 2
    return rank(a) - rank(b) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  }).filter((s) => {
    if (typeFilter !== 'ALL' && s.type !== typeFilter) return false
    if (sevFilter !== 'ALL' && s.severity !== sevFilter) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      const hay = `${s.target} ${s.value} ${s.targetId} ${s.type} ${s.severity}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const investigate = (s: Signal) => {
    const meta = TYPE_META[s.type]
    const nav = meta.navigate(s)
    if (nav) {
      setDetail(null)
      setView(nav[0] as any, nav[1] || {})
      toast.info(`${t('fraud.investigating')}: ${s.value}`)
    } else {
      toast.info(t('fraud.noInvestigation'))
    }
  }

  if (loading && signals.length === 0) return (
    <div className="space-y-4 pb-6">
      <div aria-hidden className="h-56 animate-pulse rounded-sheet bg-sw-forest motion-reduce:animate-none" />
      <SkeletonRows label={t('common.loading')} rows={5} />
    </div>
  )
  if (error && signals.length === 0) return <ErrorState message={error} onRetry={load} />

  const cards: Array<{ type: SignalType; count: number; icon: React.ComponentType<{ className?: string }>; labelKey: string; color: string }> = (['ORDER', 'PHARMACY', 'PRESCRIPTION', 'PAYMENT', 'ACCOUNT'] as SignalType[]).map((ty) => ({
    type: ty,
    count: summary?.byType[ty] ?? 0,
    icon: TYPE_META[ty].icon,
    labelKey: TYPE_META[ty].labelKey,
    color: TYPE_META[ty].color,
  }))

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      <AdminHero
        eyebrow={t('admin4.fraud.eyebrow')}
        title={t('fraud.title')}
        sub={t('fraud.subtitle')}
        value={fmtNumber((summary?.high ?? 0))}
        valueLabel={t('admin6.fraud.highLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="flex flex-wrap items-center gap-x-10 gap-y-5">
          <div className="grid flex-1 grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
            <HeroStat label={t('fraud.totalSignals')} value={summary?.total ?? 0} />
            <HeroStat label={t('fraud.high')} value={summary?.high ?? 0} />
            <HeroStat label={t('fraud.medium')} value={summary?.medium ?? 0} />
            <HeroStat label={t('fraud.low')} value={summary?.low ?? 0} />
          </div>
          {(summary?.total ?? 0) > 0 && (
            <ProgressRing value={((summary?.high ?? 0) / (summary?.total || 1)) * 100} size={84} tone="lime" label={`${Math.round(((summary?.high ?? 0) / (summary?.total || 1)) * 100)}%`} />
          )}
        </div>
      </AdminHero>

      <KpiGrid>
        <StatHero label={t('fraud.totalSignals')} value={summary?.total ?? 0} icon={<ShieldAlert aria-hidden />} tone="forest" sub={t('admin6.fraud.highShare', { pct: (summary?.total ?? 0) > 0 ? Math.round(((summary?.high ?? 0) / (summary?.total || 1)) * 100) : 0 })} />
        <StatHero label={t('fraud.high')} value={summary?.high ?? 0} icon={<AlertTriangle aria-hidden />} tone="mint" />
        <StatHero label={t('fraud.medium')} value={summary?.medium ?? 0} icon={<AlertTriangle aria-hidden />} />
        <StatHero label={t('fraud.low')} value={summary?.low ?? 0} icon={<ShieldCheck aria-hidden />} tone="mint" />
      </KpiGrid>

      {/* Type cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((c) => {
          const Icon = c.icon
          const active = typeFilter === c.type
          return (
            <Card
              key={c.type}
              className={`pressable relative transition-colors hover:border-sw-olive/60 hover:bg-sw-sage/60 ${active ? 'border-sw-forest bg-sw-mint' : ''}`}
            >
              <CardContent className="space-y-1">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => { setTypeFilter(active ? 'ALL' : c.type); setVisible(50) }}
                    className="cursor-pointer text-start text-sm text-sw-muted outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive"
                  >
                    {t(c.labelKey)}
                  </button>
                  <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${c.color}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-2xl font-bold tracking-tight tabular-nums text-sw-forest">{c.count}</div>
                <BarRow label={t('admin6.fraud.share')} value={(summary?.total ?? 0) > 0 ? `${Math.round((c.count / (summary?.total || 1)) * 100)}%` : '—'} pct={(summary?.total ?? 0) > 0 ? (c.count / (summary?.total || 1)) * 100 : 0} tone={active ? 'lime' : 'olive'} />
                <div className="text-sm font-bold text-sw-muted">
                  {active ? t('fraud.filtering') : t('fraud.tapToFilter')}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="relative">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('fraud.searchPlaceholder')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setVisible(50) }}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.fraud.searchSignals')}
          />
        </div>
        <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v as any); setVisible(50) }}>
          <SelectTrigger id="admin-fraud-type-filter" className="w-full rounded-full bg-sw-card px-5 text-base" aria-label={t('fraud.type')}><SelectValue placeholder={t('fraud.type')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('fraud.allTypes')}</SelectItem>
            {(['ORDER', 'PHARMACY', 'PRESCRIPTION', 'PAYMENT', 'ACCOUNT'] as SignalType[]).map((ty) => (
              <SelectItem key={ty} value={ty}>{t(TYPE_META[ty].labelKey)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Segmented
          ariaLabel={t('fraud.severity')}
          value={sevFilter}
          onChange={(v) => { setSevFilter(v as any); setVisible(50) }}
          options={[
            { value: 'ALL', label: t('fraud.allSeverities'), badge: summary?.total ?? 0 },
            { value: 'HIGH', label: t(SEVERITY_META.HIGH.labelKey), badge: summary?.high ?? 0 },
            { value: 'MEDIUM', label: t(SEVERITY_META.MEDIUM.labelKey), badge: summary?.medium ?? 0 },
            { value: 'LOW', label: t(SEVERITY_META.LOW.labelKey), badge: summary?.low ?? 0 },
          ]}
        />
      </div>

      {error && signals.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {filtered.length === 0 ? (
        <EmptyArt
          action={search || typeFilter !== 'ALL' || sevFilter !== 'ALL' ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setTypeFilter('ALL'); setSevFilter('ALL'); setVisible(50) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined}
          kind="shield"
          title={signals.length === 0 ? t('fraud.emptyTitle') : t('fraud.noMatchTitle')}
          sub={signals.length === 0 ? t('fraud.emptyMsg') : t('fraud.noMatchMsg')}
        />
      ) : (
        <>
          <RowList label={t('fraud.title')}>
            {filtered.slice(0, visible).map((sig, i) => {
              const meta = TYPE_META[sig.type]
              const Icon = meta.icon
              return (
                <RichRow
                  key={`${sig.targetId}-${i}`}
                  icon={<Icon aria-hidden />}
                  title={sig.value}
                  sub={`${sig.target} · ${t(meta.labelKey)}`}
                  status={t(SEVERITY_META[sig.severity].labelKey)}
                  statusTone={sig.severity === 'HIGH' ? 'bad' : sig.severity === 'MEDIUM' ? 'warn' : 'ok'}
                  meta={fmtDateTime(sig.createdAt)}
                  onClick={() => setDetail(sig)}
                />
              )
            })}
          </RowList>
          <LoadMore shown={Math.min(visible, filtered.length)} total={filtered.length}
            label={t('common.viewAll')} onMore={() => setVisible((v) => v + 50)} />
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-lg">
          <LocalizedDialogClose />
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-bold tracking-tight text-sw-forest">
                  <ShieldAlert className="h-5 w-5 text-sw-olive" />
                  {t('fraud.signalDetail')}
                </DialogTitle>
                <DialogDescription className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={SEVERITY_META[detail.severity].cls + ' text-sm'}>{t(SEVERITY_META[detail.severity].labelKey)}</Badge>
                  <Badge variant="outline" className="text-sm">{t(TYPE_META[detail.type].labelKey)}</Badge>
                  <span className="text-sm text-sw-muted"><Freshness updatedAt={detail.createdAt} /></span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-base">
                <div>
                  <div className="text-sm text-sw-muted">{t('fraud.col.target')}</div>
                  <div className="font-medium">{detail.target}</div>
                  <div className="text-sm text-sw-muted font-mono">{detail.targetId}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('fraud.col.signal')}</div>
                  <div className="font-medium">{detail.value}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted mb-1">{t('fraud.details')}</div>
                  <div className="rounded-card border bg-sw-sage p-3 max-h-48 overflow-y-auto">
                    <pre className="text-sm whitespace-pre-wrap break-all font-mono">{JSON.stringify(detail.details ?? {}, null, 2)}</pre>
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setDetail(null)}>
                  {t('common.close')}
                </Button>
                <Button arrowChip onClick={() => investigate(detail)} className="min-h-12">
                  {t('fraud.investigate')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <p className="text-sm text-sw-muted pt-2">
        {t('fraud.disclaimer')}
      </p>
    </div>
  )
}
