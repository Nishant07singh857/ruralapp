'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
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
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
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

const TYPE_META: Record<SignalType, { icon: React.ComponentType<{ className?: string }>; label: string; color: string; navigate: (s: Signal) => [string, Record<string, string>?] | null }> = {
  ORDER: { icon: ShoppingBag, label: 'Orders', color: 'bg-secondary text-success', navigate: () => ['admin-orders'] },
  PHARMACY: { icon: Store, label: 'Pharmacies', color: 'bg-secondary text-success', navigate: () => ['admin-pharmacies'] },
  PRESCRIPTION: { icon: FileText, label: 'Prescriptions', color: 'bg-secondary text-warning', navigate: () => ['admin-audit'] },
  PAYMENT: { icon: CreditCard, label: 'Payments', color: 'bg-destructive/10 text-destructive', navigate: () => ['admin-orders'] },
  ACCOUNT: { icon: User, label: 'Accounts', color: 'bg-muted text-muted-foreground', navigate: (s) => ['admin-users', { role: s.targetType === 'USER' ? 'PATIENT' : '' }] },
}

const SEVERITY_META: Record<Severity, { label: string; cls: string }> = {
  HIGH: { label: 'HIGH', cls: 'bg-destructive/10 text-destructive border-destructive/40' },
  MEDIUM: { label: 'MEDIUM', cls: 'bg-secondary text-warning border-border' },
  LOW: { label: 'LOW', cls: 'bg-muted text-muted-foreground border-border' },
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

  const cards: Array<{ type: SignalType; count: number; icon: React.ComponentType<{ className?: string }>; label: string; color: string }> = (['ORDER', 'PHARMACY', 'PRESCRIPTION', 'PAYMENT', 'ACCOUNT'] as SignalType[]).map((ty) => ({
    type: ty,
    count: summary?.byType[ty] ?? 0,
    icon: TYPE_META[ty].icon,
    label: TYPE_META[ty].label,
    color: TYPE_META[ty].color,
  }))

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-primary" />
            {t('fraud.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('fraud.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Severity summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><CardContent className="p-4 bg-muted/30 rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{t('fraud.totalSignals')}</span>
            <ShieldAlert className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="text-2xl font-semibold tabular-nums">{summary?.total ?? 0}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-destructive/10 text-destructive rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs opacity-80">{t('fraud.high')}</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="text-2xl font-semibold tabular-nums">{summary?.high ?? 0}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-secondary text-warning rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs opacity-80">{t('fraud.medium')}</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="text-2xl font-semibold tabular-nums">{summary?.medium ?? 0}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-secondary text-success rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs opacity-80">{t('fraud.low')}</span>
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="text-2xl font-semibold tabular-nums">{summary?.low ?? 0}</div>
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
              className={`cursor-pointer hover:border-primary/40 hover:shadow-sm transition ${active ? 'border-primary bg-primary/5' : ''}`}
            >
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">{c.label}</span>
                  <span className={`h-7 w-7 rounded-md flex items-center justify-center ${c.color}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-xl font-semibold tabular-nums">{c.count}</div>
                <div className="text-[13px] text-muted-foreground">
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
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder={t('fraud.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search signals"
          />
        </div>
        <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as any)}>
          <SelectTrigger><SelectValue placeholder={t('fraud.type')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('fraud.allTypes')}</SelectItem>
            {(['ORDER', 'PHARMACY', 'PRESCRIPTION', 'PAYMENT', 'ACCOUNT'] as SignalType[]).map((ty) => (
              <SelectItem key={ty} value={ty}>{TYPE_META[ty].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sevFilter} onValueChange={(v) => setSevFilter(v as any)}>
          <SelectTrigger><SelectValue placeholder={t('fraud.severity')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('fraud.allSeverities')}</SelectItem>
            {(['HIGH', 'MEDIUM', 'LOW'] as Severity[]).map((s) => (
              <SelectItem key={s} value={s}>{SEVERITY_META[s].label}</SelectItem>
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
          {/* Desktop table */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('fraud.col.severity')}</TableHead>
                    <TableHead>{t('fraud.col.type')}</TableHead>
                    <TableHead>{t('fraud.col.target')}</TableHead>
                    <TableHead>{t('fraud.col.signal')}</TableHead>
                    <TableHead>{t('fraud.col.detected')}</TableHead>
                    <TableHead className="text-right"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, 100).map((s, i) => {
                    const sev = SEVERITY_META[s.severity]
                    const meta = TYPE_META[s.type]
                    const Icon = meta.icon
                    return (
                      <TableRow
                        key={i}
                        className="cursor-pointer hover:bg-muted/30"
                        onClick={() => setDetail(s)}
                      >
                        <TableCell>
                          <Badge variant="outline" className={sev.cls + ' text-[13px] font-medium'}>
                            {sev.label}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-xs">
                            <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                            {meta.label}
                          </span>
                        </TableCell>
                        <TableCell className="font-medium truncate max-w-[180px]">{s.target}</TableCell>
                        <TableCell className="text-sm">{s.value}</TableCell>
                        <TableCell><Freshness updatedAt={s.createdAt} /></TableCell>
                        <TableCell className="text-right">
                          <ChevronRight className="h-4 w-4 inline text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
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
                  className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
                >
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className={sev.cls + ' text-[13px] font-medium'}>{sev.label}</Badge>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Icon className="h-3.5 w-3.5" /> {meta.label}
                      </span>
                    </div>
                    <div className="font-medium text-sm">{s.value}</div>
                    <div className="text-xs text-muted-foreground truncate">{s.target}</div>
                    <div className="text-[13px] text-muted-foreground pt-1 border-t border-border/40 flex items-center justify-between">
                      <Freshness updatedAt={s.createdAt} />
                      <ChevronRight className="h-3.5 w-3.5" />
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {filtered.length > 100 && (
            <p className="text-[13px] text-muted-foreground text-center">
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
                  <ShieldAlert className="h-5 w-5 text-primary" />
                  {t('fraud.signalDetail')}
                </DialogTitle>
                <DialogDescription className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={SEVERITY_META[detail.severity].cls + ' text-[13px]'}>{SEVERITY_META[detail.severity].label}</Badge>
                  <Badge variant="outline" className="text-[13px]">{TYPE_META[detail.type].label}</Badge>
                  <span className="text-[13px] text-muted-foreground"><Freshness updatedAt={detail.createdAt} /></span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">{t('fraud.col.target')}</div>
                  <div className="font-medium">{detail.target}</div>
                  <div className="text-[13px] text-muted-foreground font-mono">{detail.targetId}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{t('fraud.col.signal')}</div>
                  <div className="font-medium">{detail.value}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">{t('fraud.details')}</div>
                  <div className="rounded-md border bg-muted/30 p-3 max-h-48 overflow-y-auto">
                    <pre className="text-xs whitespace-pre-wrap break-words font-mono">{JSON.stringify(detail.details, null, 2)}</pre>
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

      <p className="text-[13px] text-muted-foreground pt-2">
        {t('fraud.disclaimer')}
      </p>
    </div>
  )
}
