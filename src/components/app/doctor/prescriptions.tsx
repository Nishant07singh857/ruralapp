'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  FileText, PlusCircle, RefreshCw, ChevronRight, User, Pill, Clock, Calendar, Search,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, OrderCardSkeleton,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface RxItem {
  id?: string
  medicineName: string
  strength?: string | null
  dosage?: string | null
  frequency?: string | null
  duration?: string | null
  quantity?: number | null
  instructions?: string | null
}

interface Prescription {
  id: string
  status: string
  doctorName: string | null
  notes: string | null
  documentUrl: string | null
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
  patient?: { id: string; user?: { name: string } | null } | null
  doctor?: { id: string; specialty: string | null; user?: { name: string } | null } | null
}

type Filter = 'all' | 'verified' | 'rejected' | 'pending'

export function DocPrescriptions() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const session = useAppStore((s) => s.session)

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState<Filter>('all')
  const [search, setSearch] = React.useState('')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Prescription | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Prescription[] }>('/prescriptions')
      setPrescriptions(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // If arrived with viewParams.id, open that prescription detail
  React.useEffect(() => {
    if (viewParams.id && prescriptions.length > 0) {
      const match = prescriptions.find((p) => p.id === viewParams.id)
      if (match) {
        setSelected(match)
        setDetailOpen(true)
      }
    }
  }, [viewParams.id, prescriptions])

  const filtered = prescriptions.filter((p) => {
    if (filter === 'verified' && p.status !== 'VERIFIED') return false
    if (filter === 'rejected' && p.status !== 'REJECTED') return false
    if (filter === 'pending' && p.status !== 'UPLOADED') return false
    if (search.trim()) {
      const q = search.toLowerCase()
      const name = p.patient?.user?.name || ''
      const meds = (p.items || []).map((i) => i.medicineName).join(' ').toLowerCase()
      if (!name.toLowerCase().includes(q) && !meds.includes(q)) return false
    }
    return true
  })

  const openDetail = (p: Prescription) => {
    setSelected(p)
    setDetailOpen(true)
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            {t('doc.prescriptions')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            All digital prescriptions you&apos;ve issued. Tap any card for full details.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setView('doc-create-rx')} aria-label={t('doc.createRx')}>
            <PlusCircle className="h-4 w-4" />
            <span className="hidden sm:inline">{t('doc.createRx')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="verified">Verified</TabsTrigger>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search by patient or medicine…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search prescriptions"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <OrderCardSkeleton key={i} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={search || filter !== 'all' ? 'No matching prescriptions' : 'No prescriptions yet'}
          message={search || filter !== 'all'
            ? 'Try adjusting your search or filter.'
            : 'Issue your first digital prescription to get started.'}
          actionLabel={search || filter !== 'all' ? undefined : t('doc.createRx')}
          onAction={search || filter !== 'all' ? undefined : () => setView('doc-create-rx')}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const itemsCount = (p.items || []).length
            const firstMed = (p.items || [])[0]?.medicineName || 'Document-only'
            const itemsSummary = itemsCount > 1
              ? `${firstMed} +${itemsCount - 1} more`
              : firstMed
            return (
              <Card
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(p)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(p)}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        <Pill className="h-4 w-4 text-primary" />
                        {itemsSummary}
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <User className="h-3 w-3" />
                        {p.patient?.user?.name || 'Patient'} • By {p.doctorName || session?.name || 'You'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={p.status} label={t(`rx.status.${p.status}`) || p.status} />
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  <div className="text-xs text-muted-foreground line-clamp-1">
                    {(p.items || []).map((i) => i.medicineName).join(', ') || 'No items'}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      <Calendar className="h-3 w-3" />
                      {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : new Date(p.createdAt).toLocaleDateString()}
                    </span>
                    {itemsCount > 0 && (
                      <Badge variant="outline" className="text-[13px] font-normal bg-muted/40">
                        {itemsCount} item{itemsCount !== 1 ? 's' : ''}
                      </Badge>
                    )}
                    {p.documentUrl && (
                      <Badge variant="outline" className="text-[13px] font-normal bg-muted/40">
                        Document attached
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              Prescription details
            </DialogTitle>
            <DialogDescription>
              {selected?.issuedAt
                ? `Issued ${new Date(selected.issuedAt).toLocaleDateString()} to ${selected?.patient?.user?.name || 'patient'}`
                : `Created ${selected ? new Date(selected.createdAt).toLocaleDateString() : ''}`}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <StatusBadge status={selected.status} label={t(`rx.status.${selected.status}`) || selected.status} />
                <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {selected.issuedAt ? `Issued ${new Date(selected.issuedAt).toLocaleDateString()}` : 'Not yet issued'}
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-md border border-border/60 p-3">
                  <div className="text-xs text-muted-foreground">Patient</div>
                  <div className="text-sm font-medium flex items-center gap-1.5 mt-0.5">
                    <User className="h-3.5 w-3.5 text-muted-foreground" />
                    {selected.patient?.user?.name || 'Unknown'}
                  </div>
                </div>
                <div className="rounded-md border border-border/60 p-3">
                  <div className="text-xs text-muted-foreground">Issued by</div>
                  <div className="text-sm font-medium mt-0.5">
                    {selected.doctorName || session?.name || 'You'}
                    {selected.doctor?.specialty && (
                      <span className="text-muted-foreground"> • {selected.doctor.specialty}</span>
                    )}
                  </div>
                </div>
              </div>

              {selected.documentUrl && (
                <a
                  href={selected.documentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-md border border-dashed border-border p-3 text-sm text-primary hover:bg-accent transition"
                >
                  View prescription document ↗
                </a>
              )}

              {selected.notes && (
                <div className="text-sm">
                  <div className="text-xs text-muted-foreground">{t('rx.notes')}</div>
                  <div className="mt-0.5">{selected.notes}</div>
                </div>
              )}

              <div>
                <div className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1">
                  <Pill className="h-3 w-3" />
                  {t('rx.items')}
                </div>
                {(selected.items || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">Document-only prescription.</p>
                ) : (
                  <div className="rounded-md border overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Medicine</TableHead>
                          <TableHead>Dosage</TableHead>
                          <TableHead>Frequency</TableHead>
                          <TableHead>Duration</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(selected.items || []).map((it, i) => (
                          <TableRow key={it.id || i}>
                            <TableCell>
                              <div className="font-medium text-sm">{it.medicineName}</div>
                              {it.strength && <div className="text-[13px] text-muted-foreground">{it.strength}</div>}
                              {it.instructions && (
                                <div className="text-[13px] text-muted-foreground mt-0.5">{it.instructions}</div>
                              )}
                            </TableCell>
                            <TableCell className="text-sm">{it.dosage || '—'}</TableCell>
                            <TableCell className="text-sm">{it.frequency || '—'}</TableCell>
                            <TableCell className="text-sm">{it.duration || '—'}</TableCell>
                            <TableCell className="text-right tabular-nums">{it.quantity ?? '—'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
