'use client'

import dynamic from 'next/dynamic'

const AdminSecurity = dynamic(() => import('./security').then(m => m.AdminSecurity), { ssr: false })

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, RowList, SkeletonRows, AgePill, safeNum, safeArr, RefreshError } from './shared'
import { useAppStore } from '@/store/app-store'
import { RichRow } from '@/components/design/rich-row'
import { ActivityFeed } from '@/components/design/activity-feed'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { api } from '@/lib/api-client'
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
import { ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'
import { AdminPrivacyQueue } from './privacy-queue'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtNumber } from '@/components/app/common/format-date'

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
  { value: 'LAB_ADMIN', labelKey: 'role.LAB_ADMIN' },
  { value: 'DELIVERY_PARTNER', labelKey: 'role.DELIVERY_PARTNER' },
  { value: 'ASHA_WORKER', labelKey: 'role.ASHA_WORKER' },
  { value: 'SUPPORT_AGENT', labelKey: 'role.SUPPORT_AGENT' },
  { value: 'PHARMACIST', labelKey: 'role.PHARMACIST' },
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
  const viewParams = useAppStore((s) => s.viewParams)
  const [search, setSearch] = React.useState(viewParams.q || '')
  const seqRef = React.useRef(0)
  const [role, setRole] = React.useState<string>('all')
  const [page, setPage] = React.useState(1)
  const [total, setTotal] = React.useState(0)
  const [totalPages, setTotalPages] = React.useState(1)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<AuditLog | null>(null)

  // Server-side pagination + role filter (audit item 49); text search
  // narrows the loaded page.
  const load = React.useCallback(async (nextPage = 1, nextRole = 'all') => {
    const seq = ++seqRef.current
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: '50' })
      if (nextRole !== 'all') params.set('actorRole', nextRole)
      const data = await api.get<{
        items: AuditLog[]
        total: number
        page: number
        totalPages: number
      }>(`/admin/audit-logs?${params.toString()}`)
      if (seq !== seqRef.current) return
      const items = safeArr<AuditLog>(data?.items).filter((l) => l && l.id)
        .map((l) => ({ ...l, action: l.action || '—' }))
      setLogs(items)
      setTotal(safeNum(data?.total, items.length))
      setPage(Math.max(1, safeNum(data?.page, nextPage)))
      setTotalPages(Math.max(1, safeNum(data?.totalPages, 1)))
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => { load(1, role) }, [load, role])

  const filtered = logs.filter((l) => {
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return (l.action || '').toLowerCase().includes(q)
        || (l.resourceType || '').toLowerCase().includes(q)
        || (l.actor?.name || '').toLowerCase().includes(q)
        || (l.actor?.email || '').toLowerCase().includes(q)
        || (l.actorId || '').toLowerCase().includes(q)
        || (l.resourceId || '').toLowerCase().includes(q)
        || (l.id || '').toLowerCase().includes(q)
    }
    return true
  })

  const openDetail = (l: AuditLog) => {
    setSelected(l)
    setDetailOpen(true)
  }

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      <AdminHero
        eyebrow={t('admin4.audit.eyebrow')}
        title={t('admin.audit')}
        sub={t('admin4.audit.last200PlatformActionsReadOnly')}
        value={fmtNumber(total)}
        valueLabel={t('admin6.audit.entriesLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={() => load(page, role)} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('admin6.audit.totalLoaded')} value={logs.length} />
          <HeroStat label={t('role.ADMIN')} value={logs.filter((l) => l.actorRole === 'ADMIN' || l.actorRole === 'SUPER_ADMIN').length} />
          <HeroStat label={t('admin6.audit.rejections')} value={logs.filter((l) => /REJECTED|FAILED|DELETED/.test(l.action)).length} />
          <HeroStat label={t('admin6.audit.approvals')} value={logs.filter((l) => /APPROVED|VERIFIED/.test(l.action)).length} />
        </div>
      </AdminHero>

      {!loading && !error && logs.length > 0 && (
        <SectionCard eyebrow={t('admin6.audit.feedEyebrow')} title={t('admin6.audit.latestActivity')}>
          <ActivityFeed
            items={logs.slice(0, 6).map((l) => ({
              icon: <History aria-hidden />,
              title: l.action.replace(/_/g, ' '),
              sub: `${l.actor?.name || l.actorId || t('admin4.audit.system')}${l.resourceType ? ` · ${l.resourceType}` : ''}`,
              time: fmtDateTime(l.createdAt),
              tone: /REJECTED|FAILED|DELETED/.test(l.action) ? 'bad' as const : /APPROVED|VERIFIED/.test(l.action) ? 'ok' as const : 'info' as const,
            }))}
          />
        </SectionCard>
      )}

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
          <SelectTrigger id="admin-audit-role-filter" className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.audit.filterByActorRole')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ROLE_OPTIONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>{t(r.labelKey)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && logs.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={() => load(page, role)} /> : null}
      <p className="text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">
        {filtered.length} / {logs.length} · {total}
      </p>
      {loading && logs.length === 0 ? (
        <SkeletonRows label={t('common.loading')} rows={6} />
      ) : error && logs.length === 0 ? (
        <ErrorState message={error} onRetry={() => load(page, role)} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind={search || role !== 'all' ? 'search' : 'doc'}
          title={search || role !== 'all' ? t('admin4.audit.noMatchingLogEntries') : t('admin4.audit.noAuditLogsYet')}
          sub={search || role !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.audit.auditEntriesWillAppearHereOnce')}
          action={search || role !== 'all' ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setRole('all') }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined}
        />
      ) : (
        <RowList label={t('admin.audit')}>
          {filtered.map((l) => (
            <RichRow
              key={l.id}
              avatarText={l.actor?.name || 'S'}
              avatarTone={/REJECTED|FAILED|DELETED/.test(l.action) ? 'sage' : 'mint'}
              title={<span className="break-all font-mono text-sm">{l.action}</span>}
              sub={`${l.actor?.name || l.actorId || t('admin4.audit.system')}${l.actorRole ? ` · ${t(`role.${l.actorRole}`) || l.actorRole}` : ''} · ${l.resourceType || t('admin4.audit.noResource')}${l.resourceId ? ` • ${l.resourceId.slice(0, 8)}…` : ''}`}
              right={(
                <span className="flex shrink-0 flex-col items-end gap-1 text-end">
                  <AgePill iso={l.createdAt} t={t} />
                  <span className="text-sm tabular-nums text-sw-muted">{fmtDateTime(l.createdAt)}</span>
                </span>
              )}
              onClick={() => openDetail(l)}
            />
          ))}
        </RowList>
      )}

      {/* Server pagination pager */}
      {!loading && !error && totalPages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="outline"
            size="sm"
            className="min-h-12 rounded-full px-5"
            disabled={loading || page <= 1}
            onClick={() => load(page - 1, role)}
          >
            {t('admin.audit.prevPage')}
          </Button>
          <span className="text-sm tabular-nums text-sw-muted">
            {t('admin.audit.pageOf', { page, total: totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="min-h-12 rounded-full px-5"
            disabled={loading || page >= totalPages}
            onClick={() => load(page + 1, role)}
          >
            {t('admin.audit.nextPage')}
          </Button>
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-xl">
          <LocalizedDialogClose />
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
                  <div className="text-sm text-sw-muted">{t('pat.action')}</div>
                  <div className="mt-1"><Badge variant="outline" className={`text-sm ${actionTone(selected.action)}`}>{selected.action}</Badge></div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.timestamp')}</div>
                  <div className="text-base">{fmtDateTime(selected.createdAt)}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.actor')}</div>
                  <div className="text-base font-medium">{selected.actor?.name || selected.actorId || t('admin4.audit.system')}</div>
                  {selected.actor?.email && <div className="text-sm text-sw-muted">{selected.actor.email}</div>}
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.actorRole')}</div>
                  <div className="text-base">{selected.actorRole ? (t(`role.${selected.actorRole}`) || selected.actorRole) : '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.resourceType')}</div>
                  <div className="text-base">{selected.resourceType || '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.resourceID')}</div>
                  <div className="text-base font-mono text-sm break-all">{selected.resourceId || '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.ipAddress')}</div>
                  <div className="text-base font-mono">{selected.ipAddress || '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.audit.logID')}</div>
                  <div className="text-base font-mono text-sm break-all">{selected.id}</div>
                </div>
              </div>

              {selected.metadata && (
                <div>
                  <div className="text-sm font-bold text-sw-muted flex items-center gap-1.5 mb-1">
                    <FileJson className="h-3.5 w-3.5" />{t('admin4.audit.metadata')}</div>
                  <pre className="rounded-card border border-sw-hairline bg-sw-sage p-3 text-sm font-mono whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
{JSON.stringify(parseMetadata(selected.metadata), null, 2)}
                  </pre>
                </div>
              )}

              <div className="rounded-card border border-sw-hairline bg-sw-sage p-2 text-sm text-sw-muted flex items-center gap-1.5">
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
