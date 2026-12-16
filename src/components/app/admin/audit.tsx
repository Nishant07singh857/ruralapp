'use client'

import dynamic from 'next/dynamic'

const AdminSecurity = dynamic(() => import('./security').then(m => m.AdminSecurity), { ssr: false })

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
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
  History, RefreshCw, Search, User, ShieldAlert, FileJson, Server,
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
  { value: 'all', labelKey: 'admin4.audit.allRoles' },
  { value: 'ADMIN', labelKey: 'role.ADMIN' },
  { value: 'SUPER_ADMIN', labelKey: 'role.SUPER_ADMIN' },
  { value: 'PHARMACY_ADMIN', labelKey: 'role.PHARMACY_ADMIN' },
  { value: 'DOCTOR', labelKey: 'role.DOCTOR' },
  { value: 'PATIENT', labelKey: 'role.PATIENT' },
]

function actionTone(action: string): string {
  if (action.includes('APPROVED') || action.includes('VERIFIED') || action.includes('SUCCESS') || action.includes('CREATED')) {
    return 'bg-sw-mint text-sw-forest border-sw-hairline'
  }
  if (action.includes('REJECTED') || action.includes('FAILED') || action.includes('CANCELLED') || action.includes('DELETED')) {
    return 'bg-destructive/10 text-destructive border-destructive/40'
  }
  if (action.includes('PENDING') || action.includes('UPDATED') || action.includes('STATUS_')) {
    return 'bg-sw-mint text-sw-forest border-sw-hairline'
  }
  return 'bg-sw-sage text-sw-forest border-sw-hairline'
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
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[1.75rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.audit.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[34px] font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-4xl">
            {t('admin.audit')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.audit.last200PlatformActionsReadOnly')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-5xl font-bold tabular-nums tracking-tight text-sw-forest">{filtered.length}</span><span className="text-lg text-sw-muted">{t('admin4.audit.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.audit.searchByActionResourceTypeActor')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.audit.searchAuditLogs')}
          />
        </div>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.audit.filterByActorRole')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLE_OPTIONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>{t(r.labelKey)}</SelectItem>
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
          title={search || role !== 'all' ? t('admin4.audit.noMatchingLogEntries') : t('admin4.audit.noAuditLogsYet')}
          message={search || role !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.audit.auditEntriesWillAppearHereOnce')}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, 200).map((l) => (
              <Card
                key={l.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(l)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(l)}
                className="pressable cursor-pointer transition-colors hover:border-sw-olive/60 hover:bg-sw-sage/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                <CardContent className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <Badge variant="outline" className={`max-w-full break-all text-[13px] ${actionTone(l.action)}`}>{l.action}</Badge>
                    <span className="text-[13px] tabular-nums text-sw-muted">
                      {new Date(l.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-base font-medium flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-sw-muted" />
                    {l.actor?.name || l.actorId || t('admin4.audit.system')}
                  </div>
                  {l.actorRole && (
                    <Badge variant="outline" className="text-[13px] bg-sw-sage">{t(`role.${l.actorRole}`) || l.actorRole}</Badge>
                  )}
                  <div className="text-[13px] text-sw-muted flex items-center gap-1.5 pt-1.5 border-t border-sw-hairline">
                    <ShieldAlert className="h-3 w-3" />
                    {l.resourceType || t('admin4.audit.noResource')} {l.resourceId ? `• ${l.resourceId.slice(0, 8)}…` : ''}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-[1.375rem] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-bold tracking-tight text-sw-forest">
              <History className="h-5 w-5 text-sw-olive" />
              <span>{t('admin4.audit.auditLogEntry')}</span>
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">{t('admin4.audit.fullDetailIncludingMetadataPayload')}</DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="text-[13px] text-sw-muted">{t('pat.action')}</div>
                  <div className="mt-1"><Badge variant="outline" className={`text-[13px] ${actionTone(selected.action)}`}>{selected.action}</Badge></div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.timestamp')}</div>
                  <div className="text-base">{new Date(selected.createdAt).toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.actor')}</div>
                  <div className="text-base font-medium">{selected.actor?.name || selected.actorId || t('admin4.audit.system')}</div>
                  {selected.actor?.email && <div className="text-[13px] text-sw-muted">{selected.actor.email}</div>}
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.actorRole')}</div>
                  <div className="text-base">{selected.actorRole ? (t(`role.${selected.actorRole}`) || selected.actorRole) : '—'}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.resourceType')}</div>
                  <div className="text-base">{selected.resourceType || '—'}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.resourceID')}</div>
                  <div className="text-base font-mono text-[13px] break-all">{selected.resourceId || '—'}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.ipAddress')}</div>
                  <div className="text-base font-mono">{selected.ipAddress || '—'}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.audit.logID')}</div>
                  <div className="text-base font-mono text-[13px] break-all">{selected.id}</div>
                </div>
              </div>

              {selected.metadata && (
                <div>
                  <div className="text-[13px] font-bold text-sw-muted flex items-center gap-1.5 mb-1">
                    <FileJson className="h-3.5 w-3.5" />{t('admin4.audit.metadata')}</div>
                  <pre className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-3 text-[13px] font-mono whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
{JSON.stringify(parseMetadata(selected.metadata), null, 2)}
                  </pre>
                </div>
              )}

              <div className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-2 text-[13px] text-sw-muted flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5" />{t('admin4.audit.everyStateChangingAPICallAppends')}</div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AdminPrivacyQueue />
      <AdminSecurity />
    </div>
  )
}
