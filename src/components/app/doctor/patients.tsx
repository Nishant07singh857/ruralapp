'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Users, RefreshCw, Search, FileText, Calendar, User, Pill, PlusCircle, ShieldCheck, ShieldOff,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, MedicineCardSkeleton,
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
  notes: string | null
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
  patient?: { id: string; user?: { name: string } | null } | null
}

interface GrantedConsent {
  id: string
  patientId: string
  patientName: string
  scope: string
  grantedAt: string
  expiresAt: string | null
}

interface PatientAgg {
  patientId: string
  name: string
  rxCount: number
  lastRxAt: string
  meds: string[]
  prescriptions: Prescription[]
  consent?: GrantedConsent | null
}

function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function uniqueMeds(prescriptions: Prescription[]): string[] {
  const set = new Set<string>()
  for (const p of prescriptions) {
    for (const it of p.items || []) {
      if (it.medicineName) set.add(it.medicineName)
    }
  }
  return Array.from(set).slice(0, 6)
}

export function DocPatients() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [grantedConsents, setGrantedConsents] = React.useState<GrantedConsent[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<PatientAgg | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [rxRes, consRes] = await Promise.all([
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ items: GrantedConsent[] }>('/consents/granted').catch(() => ({ items: [] })),
      ])
      setPrescriptions(rxRes.items || [])
      setGrantedConsents((consRes as any).items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const patients: PatientAgg[] = React.useMemo(() => {
    const consentMap = new Map(grantedConsents.map((c) => [c.patientId, c]))
    const map = new Map<string, PatientAgg>()
    for (const p of prescriptions) {
      const pid = p.patient?.id
      if (!pid) continue
      const name = p.patient?.user?.name || 'Unknown'
      const existing = map.get(pid)
      if (existing) {
        existing.rxCount += 1
        if (new Date(p.issuedAt || p.createdAt) > new Date(existing.lastRxAt)) {
          existing.lastRxAt = p.issuedAt || p.createdAt
        }
        existing.prescriptions.push(p)
        for (const m of uniqueMeds([p])) {
          if (!existing.meds.includes(m)) existing.meds.push(m)
        }
        existing.meds = existing.meds.slice(0, 6)
      } else {
        map.set(pid, {
          patientId: pid,
          name,
          rxCount: 1,
          lastRxAt: p.issuedAt || p.createdAt,
          meds: uniqueMeds([p]),
          prescriptions: [p],
          consent: consentMap.get(pid) || null,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => new Date(b.lastRxAt).getTime() - new Date(a.lastRxAt).getTime())
  }, [prescriptions, grantedConsents])

  const filtered = patients.filter((p) => !search.trim() || p.name.toLowerCase().includes(search.toLowerCase()))

  const openDetail = (p: PatientAgg) => {
    setSelected(p)
    setDetailOpen(true)
  }

  // Count consent stats
  const consentCount = patients.filter((p) => p.consent).length
  const noConsentCount = patients.length - consentCount

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            {t('doc.patients')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Patients aggregated from your prescriptions. Tap a card to see all prescriptions for that patient.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setView('doc-create-rx')} aria-label={t('doc.createRx')}>
            <PlusCircle className="h-4 w-4" />
            <span className="hidden sm:inline">{t('doc.createRx')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={load} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Input
          placeholder="Search patient by name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          aria-label="Search patients"
        />
      </div>

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <MedicineCardSkeleton key={i} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search ? 'No matching patients' : 'No patients yet'}
          message={search
            ? 'Try a different search term.'
            : 'Once you issue prescriptions, your patients will appear here.'}
          actionLabel={search ? undefined : t('doc.createRx')}
          onAction={search ? undefined : () => setView('doc-create-rx')}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card>
              <CardContent className="p-4 bg-muted/30 rounded-lg">
                <div className="text-xs text-muted-foreground">Total patients</div>
                <div className="text-2xl font-semibold tabular-nums">{patients.length}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-emerald-50 text-emerald-700 rounded-lg">
                <div className="text-xs opacity-80">Prescriptions issued</div>
                <div className="text-2xl font-semibold tabular-nums">{prescriptions.length}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-teal-50 text-teal-700 rounded-lg">
                <div className="text-xs opacity-80">Avg Rx per patient</div>
                <div className="text-2xl font-semibold tabular-nums">
                  {(prescriptions.length / Math.max(1, patients.length)).toFixed(1)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-amber-50 text-amber-700 rounded-lg">
                <div className="text-xs opacity-80">Recent activity</div>
                <div className="text-2xl font-semibold tabular-nums">
                  {patients.filter((p) => {
                    const d = new Date(p.lastRxAt)
                    const days = (Date.now() - d.getTime()) / 86400000
                    return days <= 30
                  }).length}
                  <span className="text-xs font-normal ml-1">last 30d</span>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-emerald-50 text-emerald-700 rounded-lg">
                <div className="text-xs opacity-80 inline-flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  With consent
                </div>
                <div className="text-2xl font-semibold tabular-nums">
                  {consentCount}
                  <span className="text-xs font-normal text-muted-foreground ml-1">/ {patients.length}</span>
                </div>
              </CardContent>
            </Card>
          </div>

          {noConsentCount > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              <ShieldOff className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                {noConsentCount} patient{noConsentCount > 1 ? 's have' : ' has'} not granted you access to their full health record.
                You can still issue prescriptions, but cannot view their medication history without consent.
              </span>
            </div>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((p) => (
              <Card
                key={p.patientId}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(p)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(p)}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <Avatar className="h-10 w-10 bg-primary/10 text-primary">
                      <AvatarFallback>{initials(p.name) || '?'}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        {p.name}
                      </div>
                      <div className="text-xs text-muted-foreground">{p.rxCount} prescription{p.rxCount !== 1 ? 's' : ''}</div>
                    </div>
                    {p.consent ? (
                      <Badge variant="outline" className="text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200 shrink-0" title={t('consent.hasConsent')}>
                        <ShieldCheck className="h-2.5 w-2.5 mr-0.5" />
                        {t('consent.hasConsent')}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-amber-700 bg-amber-50 border-amber-200 shrink-0" title={t('consent.noConsent')}>
                        <ShieldOff className="h-2.5 w-2.5 mr-0.5" />
                        {t('consent.noConsent')}
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                      <Pill className="h-3 w-3" />
                      Recent medicines
                    </div>
                    {p.meds.length === 0 ? (
                      <div className="text-xs text-muted-foreground">—</div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {p.meds.map((m) => (
                          <Badge key={m} variant="outline" className="text-[10px] font-normal bg-muted/40">
                            {m}
                          </Badge>
                        ))}
                        {p.meds.length === 6 && (
                          <Badge variant="outline" className="text-[10px] font-normal bg-muted/40">
                            +more
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>

                  {p.consent && (
                    <div className="text-[11px] text-muted-foreground bg-emerald-50/60 rounded-md px-2 py-1">
                      Scope: <span className="font-medium text-emerald-800">{t(`consent.scope.${p.consent.scope}`)}</span>
                      {p.consent.expiresAt && (
                        <span className="ml-1">• exp {new Date(p.consent.expiresAt).toLocaleDateString()}</span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-1.5 border-t border-border/40">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" /> Last Rx
                    </span>
                    <span>{new Date(p.lastRxAt).toLocaleDateString()}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Avatar className="h-8 w-8 bg-primary/10 text-primary">
                <AvatarFallback>{selected ? initials(selected.name) : '?'}</AvatarFallback>
              </Avatar>
              {selected?.name}
            </DialogTitle>
            <DialogDescription>
              {selected?.prescriptions.length || 0} prescription{(selected?.prescriptions.length || 0) !== 1 ? 's' : ''} issued by you
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              {selected.prescriptions.map((p) => {
                const itemsCount = (p.items || []).length
                const firstMed = (p.items || [])[0]?.medicineName || 'Document-only'
                return (
                  <div key={p.id} className="rounded-lg border border-border/60 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate flex items-center gap-1.5">
                          <FileText className="h-3.5 w-3.5 text-primary" />
                          {firstMed}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Issued {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : new Date(p.createdAt).toLocaleDateString()} • {itemsCount} item{itemsCount !== 1 ? 's' : ''}
                        </div>
                      </div>
                      <StatusBadge status={p.status} label={t(`rx.status.${p.status}`) || p.status} />
                    </div>

                    {p.notes && (
                      <div className="text-xs text-muted-foreground bg-muted/30 rounded-md px-2 py-1.5">
                        <span className="font-medium text-foreground">Notes: </span>{p.notes}
                      </div>
                    )}

                    {itemsCount > 0 && (
                      <div className="rounded-md border overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Medicine</TableHead>
                              <TableHead>Dosage</TableHead>
                              <TableHead>Duration</TableHead>
                              <TableHead className="text-right">Qty</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {(p.items || []).map((it, i) => (
                              <TableRow key={it.id || i}>
                                <TableCell>
                                  <div className="font-medium text-sm">{it.medicineName}</div>
                                  {it.strength && <div className="text-[11px] text-muted-foreground">{it.strength}</div>}
                                  {it.instructions && (
                                    <div className="text-[11px] text-muted-foreground mt-0.5">{it.instructions}</div>
                                  )}
                                </TableCell>
                                <TableCell className="text-sm">
                                  {it.dosage || '—'}
                                  {it.frequency && <div className="text-[11px] text-muted-foreground">{it.frequency}</div>}
                                </TableCell>
                                <TableCell className="text-sm">{it.duration || '—'}</TableCell>
                                <TableCell className="text-right tabular-nums">{it.quantity ?? '—'}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </div>
                )
              })}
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
