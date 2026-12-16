'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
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
  ChevronRight, AlertTriangle, ShieldCheck, ArrowRight,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
  ORDER: { icon: ShoppingBag, labelKey: 'admin4.fraud.typeOrders', color: 'bg-sw-mint text-sw-olive', navigate: () => ['admin-orders'] },
  PHARMACY: { icon: Store, labelKey: 'admin4.fraud.typePharmacies', color: 'bg-sw-mint text-sw-olive', navigate: () => ['admin-pharmacies'] },
  PRESCRIPTION: { icon: FileText, labelKey: 'admin4.fraud.typePrescriptions', color: 'bg-sw-mint text-sw-olive', navigate: () => ['admin-audit'] },
  PAYMENT: { icon: CreditCard, labelKey: 'admin4.fraud.typePayments', color: 'bg-destructive/10 text-destructive', navigate: () => ['admin-orders'] },
  ACCOUNT: { icon: User, labelKey: 'admin4.fraud.typeAccounts', color: 'bg-sw-sage text-sw-muted', navigate: (s) => ['admin-users', { role: s.targetType === 'USER' ? 'PATIENT' : '' }] },
}

const SEVERITY_META: Record<Severity, { labelKey: string; cls: string }> = {
  HIGH: { labelKey: 'admin4.fraud.sevHigh', cls: 'bg-destructive/10 text-destructive border-destructive/40' },
  MEDIUM: { labelKey: 'admin4.fraud.sevMedium', cls: 'bg-sw-mint text-sw-olive border-sw-hairline' },
  LOW: { labelKey: 'admin4.fraud.sevLow', cls: 'bg-sw-sage text-sw-muted border-sw-hairline' },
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

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ signals: Signal[]; summary: Summary }>('/admin/fraud')
      setSignals(data.signals || [])
      setSummary(data.summary || null)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = signals.filter((s) => {
    if (typeFilter !== 'ALL' && s.type !== typeFilter) return false
    if (sevFilter !== 'ALL' && s.severity !== sevFilter) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      if (!s.target.toLowerCase().includes(q) && !s.value.toLowerCase().includes(q)) return false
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

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  const cards: Array<{ type: SignalType; count: number; icon: React.ComponentType<{ className?: string }>; labelKey: string; color: string }> = (['ORDER', 'PHARMACY', 'PRESCRIPTION', 'PAYMENT', 'ACCOUNT'] as SignalType[]).map((ty) => ({
    type: ty,
    count: summary?.byType[ty] ?? 0,
    icon: TYPE_META[ty].icon,
    labelKey: TYPE_META[ty].labelKey,
    color: TYPE_META[ty].color,
  }))

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div>
          <Eyebrow>{t('admin4.fraud.eyebrow')}</Eyebrow>
          <h1 className="mt-2 flex flex-wrap items-center gap-3 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            <ShieldAlert className="h-5 w-5 text-sw-olive" />
            {t('fraud.title')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('fraud.subtitle')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-5xl font-medium tabular-nums tracking-tight text-sw-forest">{summary?.high ?? 0}</span><span className="text-lg text-sw-muted">{t('admin4.fraud.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Severity summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><CardContent className="p-4 bg-sw-sage rounded-[1.25rem]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-sw-muted">{t('fraud.totalSignals')}</span>
            <ShieldAlert className="h-4 w-4 text-sw-muted" />
          </div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{summary?.total ?? 0}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-destructive/10 text-destructive rounded-[1.25rem]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] opacity-80">{t('fraud.high')}</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{summary?.high ?? 0}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-sw-mint text-sw-olive rounded-[1.25rem]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] opacity-80">{t('fraud.medium')}</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{summary?.medium ?? 0}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-sw-mint text-sw-olive rounded-[1.25rem]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] opacity-80">{t('fraud.low')}</span>
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{summary?.low ?? 0}</div>
        </CardContent></Card>
      </div>

      {/* Type cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((c) => {
          const Icon = c.icon
          const active = typeFilter === c.type
          return (
            <Card
              key={c.type}
              role="button"
              tabIndex={0}
              onClick={() => setTypeFilter(active ? 'ALL' : c.type)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setTypeFilter(active ? 'ALL' : c.type)}
              className={`cursor-pointer hover:border-sw-olive/50  transition ${active ? 'border-sw-olive bg-sw-sage' : ''}`}
            >
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] text-sw-muted">{t(c.labelKey)}</span>
                  <span className={`h-10 w-10 rounded-full flex items-center justify-center ${c.color}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{c.count}</div>
                <div className="text-[13px] text-sw-muted">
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
            onChange={(e) => setSearch(e.target.value)}
            className="min-h-12 rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.fraud.searchSignals')}
          />
        </div>
        <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as any)}>
          <SelectTrigger><SelectValue placeholder={t('fraud.type')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('fraud.allTypes')}</SelectItem>
            {(['ORDER', 'PHARMACY', 'PRESCRIPTION', 'PAYMENT', 'ACCOUNT'] as SignalType[]).map((ty) => (
              <SelectItem key={ty} value={ty}>{t(TYPE_META[ty].labelKey)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sevFilter} onValueChange={(v) => setSevFilter(v as any)}>
          <SelectTrigger><SelectValue placeholder={t('fraud.severity')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('fraud.allSeverities')}</SelectItem>
            {(['HIGH', 'MEDIUM', 'LOW'] as Severity[]).map((s) => (
              <SelectItem key={s} value={s}>{t(SEVERITY_META[s].labelKey)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Signals table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={signals.length === 0 ? t('fraud.emptyTitle') : t('fraud.noMatchTitle')}
          message={signals.length === 0 ? t('fraud.emptyMsg') : t('fraud.noMatchMsg')}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, 50).map((s, i) => {
              const sev = SEVERITY_META[s.severity]
              const meta = TYPE_META[s.type]
              const Icon = meta.icon
              return (
                <Card
                  key={i}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDetail(s)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setDetail(s)}
                  className="cursor-pointer hover:border-sw-olive/50  transition"
                >
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className={sev.cls + ' text-[13px] font-medium'}>{t(sev.labelKey)}</Badge>
                      <span className="inline-flex items-center gap-1 text-[13px] text-sw-muted">
                        <Icon className="h-3.5 w-3.5" /> {t(meta.labelKey)}
                      </span>
                    </div>
                    <div className="font-medium text-base">{s.value}</div>
                    <div className="text-[13px] text-sw-muted truncate">{s.target}</div>
                    <div className="text-[13px] text-sw-muted pt-1 border-t border-sw-hairline flex items-center justify-between">
                      <Freshness updatedAt={s.createdAt} />
                      <ChevronRight className="h-3.5 w-3.5" />
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {filtered.length > 100 && (
            <p className="text-[13px] text-sw-muted text-center">
              {t('fraud.showingFirst', { n: 100, total: filtered.length })}
            </p>
          )}
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="sm:max-w-lg">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-sw-olive" />
                  {t('fraud.signalDetail')}
                </DialogTitle>
                <DialogDescription className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={SEVERITY_META[detail.severity].cls + ' text-[13px]'}>{t(SEVERITY_META[detail.severity].labelKey)}</Badge>
                  <Badge variant="outline" className="text-[13px]">{t(TYPE_META[detail.type].labelKey)}</Badge>
                  <span className="text-[13px] text-sw-muted"><Freshness updatedAt={detail.createdAt} /></span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-base">
                <div>
                  <div className="text-[13px] text-sw-muted">{t('fraud.col.target')}</div>
                  <div className="font-medium">{detail.target}</div>
                  <div className="text-[13px] text-sw-muted font-mono">{detail.targetId}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('fraud.col.signal')}</div>
                  <div className="font-medium">{detail.value}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted mb-1">{t('fraud.details')}</div>
                  <div className="rounded-[1.25rem] border bg-sw-sage p-3 max-h-48 overflow-y-auto">
                    <pre className="text-[13px] whitespace-pre-wrap break-words font-mono">{JSON.stringify(detail.details, null, 2)}</pre>
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setDetail(null)}>
                  {t('common.close')}
                </Button>
                <Button onClick={() => investigate(detail)}>
                  {t('fraud.investigate')} <ArrowRight className="h-4 w-4 ml-1.5" />
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <p className="text-[13px] text-sw-muted pt-2">
        {t('fraud.disclaimer')}
      </p>
    </div>
  )
}
