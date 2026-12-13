'use client'

import dynamic from 'next/dynamic'

const AdminSecurity = dynamic(() => import('./security').then(m => m.AdminSecurity), { ssr: false })

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  History, RefreshCw, Search, User, Clock, ShieldAlert, FileJson, Server,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { AdminPrivacyQueue } from './privacy-queue'

interface Actor {
  id: string
  name: string
  email: string
  role: string
}

interface AuditLog {
  id: string
  actorId?: string | null
  actorRole?: string | null
  action: string
  resourceType?: string | null
  resourceId?: string | null
  metadata?: string | null
  ipAddress?: string | null
  createdAt: string
  actor?: Actor | null
}

const ROLE_OPTIONS = [
  { value: 'all', label: 'All roles' },
  { value: 'ADMIN', label: 'Admin' },
  { value: 'SUPER_ADMIN', label: 'Super admin' },
  { value: 'PHARMACY_ADMIN', label: 'Pharmacy admin' },
  { value: 'DOCTOR', label: 'Doctor' },
  { value: 'PATIENT', label: 'Patient' },
]

function actionTone(action: string): string {
  if (action.includes('APPROVED') || action.includes('VERIFIED') || action.includes('SUCCESS') || action.includes('CREATED')) {
    return 'bg-secondary text-success border-border'
  }
  if (action.includes('REJECTED') || action.includes('FAILED') || action.includes('CANCELLED') || action.includes('DELETED')) {
    return 'bg-destructive/10 text-destructive border-destructive/40'
  }
  if (action.includes('PENDING') || action.includes('UPDATED') || action.includes('STATUS_')) {
    return 'bg-secondary text-warning border-border'
  }
  return 'bg-muted text-muted-foreground border-border'
}

function parseMetadata(raw?: string | null): any {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export function AdminAudit() {
  const t = useT()

  const [logs, setLogs] = React.useState<AuditLog[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [role, setRole] = React.useState<string>('all')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<AuditLog | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: AuditLog[]; total: number }>('/admin/audit-logs')
      setLogs(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = logs.filter((l) => {
    if (role !== 'all' && l.actorRole !== role) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return l.action.toLowerCase().includes(q)
        || (l.resourceType || '').toLowerCase().includes(q)
        || (l.actor?.name || '').toLowerCase().includes(q)
        || (l.resourceId || '').toLowerCase().includes(q)
    }
    return true
  })

  const openDetail = (l: AuditLog) => {
    setSelected(l)
    setDetailOpen(true)
  }

  return (
    <div className="space-y-4">
      <AdminPrivacyQueue />
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            {t('admin.audit')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Last 200 platform actions. Read-only — every state-changing API call writes an entry here.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search by action, resource type, actor or id…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search audit logs"
          />
        </div>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-[200px]" aria-label="Filter by actor role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLE_OPTIONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={History}
          title={search || role !== 'all' ? 'No matching log entries' : 'No audit logs yet'}
          message={search || role !== 'all' ? 'Try adjusting your filters.' : 'Audit entries will appear here once platform actions happen.'}
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden lg:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead>Resource ID</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, 200).map((l) => (
                    <TableRow key={l.id} onClick={() => openDetail(l)} className="cursor-pointer hover:bg-accent/40">
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(l.createdAt).toLocaleString()}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-sm flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          {l.actor?.name || l.actorId || 'System'}
                        </div>
                      </TableCell>
                      <TableCell>
                        {l.actorRole ? (
                          <Badge variant="outline" className="text-[13px] bg-muted/40">{t(`role.${l.actorRole}`) || l.actorRole}</Badge>
                        ) : '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={`text-[13px] ${actionTone(l.action)}`}>{l.action}</Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{l.resourceType || '—'}</TableCell>
                      <TableCell className="font-mono text-[13px] text-muted-foreground">{l.resourceId ? l.resourceId.slice(0, 12) + '…' : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="lg:hidden grid gap-3">
            {filtered.slice(0, 200).map((l) => (
              <Card
                key={l.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(l)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(l)}
                className="cursor-pointer hover:border-primary/40 transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant="outline" className={`text-[13px] ${actionTone(l.action)}`}>{l.action}</Badge>
                    <span className="text-[13px] text-muted-foreground whitespace-nowrap">
                      {new Date(l.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-sm font-medium flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-muted-foreground" />
                    {l.actor?.name || l.actorId || 'System'}
                  </div>
                  {l.actorRole && (
                    <Badge variant="outline" className="text-[13px] bg-muted/40">{t(`role.${l.actorRole}`) || l.actorRole}</Badge>
                  )}
                  <div className="text-xs text-muted-foreground flex items-center gap-1.5 pt-1.5 border-t border-border/40">
                    <ShieldAlert className="h-3 w-3" />
                    {l.resourceType || 'No resource'} {l.resourceId ? `• ${l.resourceId.slice(0, 8)}…` : ''}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              <span>Audit log entry</span>
            </DialogTitle>
            <DialogDescription>Full detail including metadata payload.</DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-muted-foreground">Action</div>
                  <div className="mt-1"><Badge variant="outline" className={`text-[13px] ${actionTone(selected.action)}`}>{selected.action}</Badge></div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Timestamp</div>
                  <div className="text-sm">{new Date(selected.createdAt).toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Actor</div>
                  <div className="text-sm font-medium">{selected.actor?.name || selected.actorId || 'System'}</div>
                  {selected.actor?.email && <div className="text-xs text-muted-foreground">{selected.actor.email}</div>}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Actor role</div>
                  <div className="text-sm">{selected.actorRole ? (t(`role.${selected.actorRole}`) || selected.actorRole) : '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Resource type</div>
                  <div className="text-sm">{selected.resourceType || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Resource ID</div>
                  <div className="text-sm font-mono text-xs break-all">{selected.resourceId || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">IP address</div>
                  <div className="text-sm font-mono">{selected.ipAddress || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Log ID</div>
                  <div className="text-sm font-mono text-xs break-all">{selected.id}</div>
                </div>
              </div>

              {selected.metadata && (
                <div>
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1">
                    <FileJson className="h-3.5 w-3.5" />Metadata
                  </div>
                  <pre className="rounded-md border border-border/60 bg-muted/30 p-3 text-xs font-mono overflow-x-auto max-h-48 overflow-y-auto">
{JSON.stringify(parseMetadata(selected.metadata), null, 2)}
                  </pre>
                </div>
              )}

              <div className="rounded-md border border-border/60 bg-muted/20 p-2 text-[13px] text-muted-foreground flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5" />
                Every state-changing API call appends an entry here. Use this trail to investigate incidents.
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
      <AdminSecurity />
    </div>
  )
}
