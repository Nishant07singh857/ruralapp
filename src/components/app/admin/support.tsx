'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm, LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, RowList, SkeletonRows, KpiGrid, AgePill, safeArr, LoadMore, RefreshError } from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { Segmented } from '@/components/design/segmented'
import { RichRow } from '@/components/design/rich-row'
import { EmptyArt } from '@/components/design/empty-art'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  Headphones, RefreshCw, Send, Search, User,
} from 'lucide-react'
import { ErrorState, StatusBadge, Freshness } from '@/components/app/common/states'
import { useRealtimeSocket } from '@/components/app/realtime-provider'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtNumber } from '@/components/app/common/format-date'

const CATEGORIES = ['ORDER', 'PHARMACY', 'DOCTOR', 'PAYMENT', 'DELIVERY', 'ACCOUNT', 'PRESCRIPTION', 'REFUND']
const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']

interface Message {
  id: string
  ticketId: string
  senderId: string | null
  senderRole: string | null
  content: string
  createdAt: string
}

interface AdminTicket {
  id: string
  category: string
  subject: string
  description: string | null
  status: string
  priority: string
  orderId: string | null
  createdAt: string
  updatedAt: string
  user: { id: string; name: string; email: string; role: string } | null
  messages?: Message[]
}

// ---------------- Detail dialog with admin actions ----------------
function TicketDetailDialog({
  ticketId, open, onOpenChange, onStatusChanged,
}: {
  ticketId: string | null
  open: boolean
  onOpenChange: (o: boolean) => void
  onStatusChanged: () => void
}) {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const socket = useRealtimeSocket()
  const [ticket, setTicket] = React.useState<AdminTicket | null>(null)
  const [messages, setMessages] = React.useState<Message[]>([])
  const [loading, setLoading] = React.useState(false)
  const [reply, setReply] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [updatingStatus, setUpdatingStatus] = React.useState(false)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const sendRef = React.useRef(false)
  const statusRef = React.useRef(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)

  const load = React.useCallback(async () => {
    if (!ticketId) return
    setLoading(true)
    setLoadError(null)
    try {
      const data = await api.get<{ ticket: AdminTicket & { messages: Message[] } }>(`/support/tickets/${ticketId}`)
      if (!data?.ticket) throw new Error(t('pat.ticketNotFound'))
      setTicket({ ...data.ticket, subject: data.ticket.subject || '—', status: data.ticket.status || 'OPEN', category: data.ticket.category || 'ACCOUNT' })
      setMessages(safeArr<Message>(data.ticket.messages).filter((m) => m && m.id)
        .map((m) => ({ ...m, content: m.content || '' })))
    } catch (e) {
      setLoadError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [ticketId, t])

  React.useEffect(() => {
    if (open && ticketId) {
      load()
      try { setReply(sessionStorage.getItem(`support-draft-${ticketId}`) || '') } catch { /* ignore */ }
    }
  }, [open, ticketId, load])

  // Ticket channels are fail-closed on the realtime service (no grant
  // endpoint exists for them yet), so do not emit a subscribe that will be
  // rejected. The handler stays wired for when ticket grants land; until
  // then messages refresh on open and after sending.
  React.useEffect(() => {
    if (!socket || !open || !ticketId) return
    const handler = (payload: any) => {
      if (!payload || payload.ticketId !== ticketId) return
      load()
    }
    socket.on('ticket:message', handler)
    return () => {
      socket.off('ticket:message', handler)
    }
  }, [socket, open, ticketId, load])

  React.useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages])

  const send = async () => {
    if (!ticketId || !reply.trim() || sendRef.current) return
    sendRef.current = true
    setSending(true)
    try {
      await api.post(`/support/tickets/${ticketId}/messages`, { content: reply.trim() })
      setReply(''); try { sessionStorage.removeItem(`support-draft-${ticketId}`) } catch { /* ignore */ }
      await load()
      onStatusChanged()
      toast.success(t('support.sent'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      sendRef.current = false
      setSending(false)
    }
  }

  const updateStatus = async (status: string) => {
    if (!ticketId || !ticket || statusRef.current) return
    if ((ticket.status === 'CLOSED' || ticket.status === 'RESOLVED') && status === 'OPEN' && !await confirm(t(`support.status.${status}`))) return
    if (status === 'CLOSED' && !await confirm(t(`support.status.${status}`), { destructive: true })) return
    statusRef.current = true
    setUpdatingStatus(true)
    try {
      await api.patch(`/support/tickets/${ticketId}`, { status })
      toast.success(t('admin4.support.statusChanged', { status: t(`support.status.${status}`) }))
      await load()
      onStatusChanged()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      statusRef.current = false
      setUpdatingStatus(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {confirmDialog}
      <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-2xl">
          <LocalizedDialogClose />
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-bold tracking-tight text-sw-forest">
            <Headphones className="h-5 w-5 text-sw-olive" />
            {ticket?.subject || t('pat2.support.ticket')}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2 flex-wrap">
            {ticket && <StatusBadge status={ticket.status} label={t(`support.status.${ticket.status}`)} />}
            {ticket && <Badge variant="outline" className="text-sm">{t(`support.cat.${ticket.category}`)}</Badge>}
            {ticket?.user && (
              <span className="text-sm text-sw-muted inline-flex items-center gap-1">
                • <User className="h-3 w-3" /> {ticket.user.name} ({ticket.user.email})
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {loading && !ticket ? (
          <div className="py-8 text-center text-base text-sw-muted" role="status" aria-busy="true">{t('common.loading')}</div>
        ) : loadError && !ticket ? (
          <ErrorState message={loadError} onRetry={load} />
        ) : ticket ? (
          <div className="space-y-3">
            {ticket.description && (
              <div className="rounded-card bg-sw-sage px-3 py-2 text-base">
                <div className="text-sm text-sw-muted mb-0.5">{t('support.description')}</div>
                {ticket.description}
              </div>
            )}

            <div ref={scrollRef} className="max-h-[40dvh] overflow-y-auto space-y-2 pr-1">
              {messages.length === 0 ? (
                <div className="text-center text-base text-sw-muted py-4">{t('support.empty')}</div>
              ) : (
                messages.map((m) => {
                  const mine = m.senderRole === 'AGENT'
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[88%] rounded-card px-4 py-3 sm:max-w-[75%] ${mine ? 'rounded-ee-md bg-sw-forest text-sw-cream' : 'rounded-es-md bg-sw-sage text-sw-ink'}`}>
                        <div className={`mb-0.5 text-sm font-bold ${mine ? 'text-sw-lime' : 'text-sw-forest'}`}>
                          {m.senderRole === 'USER' ? t('support.user') : m.senderRole === 'AGENT' ? t('support.agent') : m.senderRole === 'AI' ? t('support.ai') : '—'}
                        </div>
                        <div className="whitespace-pre-wrap break-words text-base leading-relaxed">{m.content}</div>
                        <div className={`mt-1 text-sm tabular-nums ${mine ? 'text-sw-cream/80' : 'text-sw-muted'}`}>{fmtDateTime(m.createdAt)}</div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Reply box */}
            <div className="flex items-end gap-2 border-t pt-3">
              <Textarea
                rows={2}
                value={reply}
                onChange={(e) => { setReply(e.target.value); try { sessionStorage.setItem(`support-draft-${ticketId}`, e.target.value) } catch { /* ignore */ } }}
                placeholder={t('support.replyAsAgent')}
                aria-label={t('support.replyAsAgent')}
                className="min-h-14 resize-none rounded-card bg-sw-card px-4 py-3 text-base"
                maxLength={4000}
              />
              <Button size="icon" onClick={send} disabled={sending || !reply.trim()} aria-busy={sending || undefined} aria-label={t('support.send')} className="min-h-12 min-w-12 shrink-0 bg-sw-lime text-sw-forest hover:bg-sw-mint">
                <Send className="size-5 rtl:-scale-x-100" aria-hidden="true" />
              </Button>
            </div>

            {/* Status update */}
            <div className="border-t pt-3">
              <div className="flex items-center gap-2 mb-2">
                <span className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink">{t('support.updateStatus')}:</span>
                {ticket.status !== 'CLOSED' && (
                  <Badge variant="outline" className="text-sm">
                    {t('admin4.support.currentLabel')} {t(`support.status.${ticket.status}`)}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {STATUSES.map((s) => {
                  if (s === ticket.status) return null
                  return (
                    <Button
                      key={s}
                      size="sm"
                      variant="outline"
                      className="min-h-12"
                      onClick={() => updateStatus(s)}
                      disabled={updatingStatus || sending}
                    >
                      {t(`support.status.${s}`)}
                    </Button>
                  )
                })}
              </div>
            </div>
          </div>
        ) : (
          <EmptyArt kind="heart" title={t('pat.ticketNotFound')} />
        )}
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Admin support view ----------------
export function AdminSupportView() {
  const t = useT()
  const [tickets, setTickets] = React.useState<AdminTicket[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState('')
  const [categoryFilter, setCategoryFilter] = React.useState('')
  const [detailId, setDetailId] = React.useState<string | null>(null)
  const [visible, setVisible] = React.useState(50)
  const seqRef = React.useRef(0)

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set('status', statusFilter)
      if (categoryFilter) params.set('category', categoryFilter)
      if (search) params.set('search', search)
      const data = await api.get<{ items: AdminTicket[] }>(`/admin/support/tickets${params.toString() ? `?${params.toString()}` : ''}`)
      if (seq !== seqRef.current) return
      setTickets(safeArr<AdminTicket>(data?.items).filter((x) => x && x.id)
        .map((x) => ({ ...x, subject: x.subject || '—', status: x.status || 'OPEN', category: x.category || 'ACCOUNT' })))
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [statusFilter, categoryFilter, search])

  // Debounced: typing must not fire a request per keystroke.
  React.useEffect(() => {
    const id = setTimeout(() => { void load() }, search ? 300 : 0)
    return () => clearTimeout(id)
  }, [load, search])


  // Stats
  const stats = {
    total: tickets.length,
    open: tickets.filter((t) => t.status === 'OPEN').length,
    inProgress: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
    resolved: tickets.filter((t) => t.status === 'RESOLVED').length,
  }

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      <AdminHero
        eyebrow={t('admin4.support.eyebrow')}
        title={t('support.admin.title')}
        sub={t('support.admin.subtitle')}
        value={fmtNumber(stats.open)}
        valueLabel={t('admin6.support.openLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('order.total')} value={stats.total} />
          <HeroStat label={t('support.status.OPEN')} value={stats.open} />
          <HeroStat label={t('support.status.IN_PROGRESS')} value={stats.inProgress} />
          <HeroStat label={t('support.status.RESOLVED')} value={stats.resolved} sub={stats.total > 0 ? t('admin6.support.resolvedShare', { pct: Math.round((stats.resolved / stats.total) * 100) }) : undefined} />
        </div>
      </AdminHero>

      <KpiGrid>
        <StatHero label={t('order.total')} value={stats.total} icon={<Headphones aria-hidden />} tone="forest" />
        <StatHero label={t('support.status.OPEN')} value={stats.open} tone="mint" sub={t('admin6.support.needsReply')} />
        <StatHero label={t('support.status.IN_PROGRESS')} value={stats.inProgress} />
        <StatHero label={t('support.status.RESOLVED')} value={stats.resolved} tone="mint" sub={stats.total > 0 ? t('admin6.support.resolvedShare', { pct: Math.round((stats.resolved / stats.total) * 100) }) : undefined} />
      </KpiGrid>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-3">
        <div className="relative">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.support.searchBySubject')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setVisible(50) }}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.support.searchTickets')}
          />
        </div>
        <Segmented
          ariaLabel={t('support.status')}
          value={['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(statusFilter) ? statusFilter : 'ALL'}
          onChange={(v) => { setStatusFilter(v === 'ALL' ? '' : v); setVisible(50) }}
          options={[
            { value: 'ALL', label: t('admin4.orders.allStatuses'), badge: stats.total },
            { value: 'OPEN', label: t('support.status.OPEN'), badge: stats.open },
            { value: 'IN_PROGRESS', label: t('support.status.IN_PROGRESS'), badge: stats.inProgress },
            { value: 'RESOLVED', label: t('support.status.RESOLVED'), badge: stats.resolved },
            { value: 'CLOSED', label: t('support.status.CLOSED') },
          ]}
        />
        <Select value={categoryFilter || 'ALL'} onValueChange={(v) => { setCategoryFilter(v === 'ALL' ? '' : v); setVisible(50) }}>
          <SelectTrigger id="admin-support-category" className="w-full rounded-full bg-sw-card px-5 text-base" aria-label={t('coupon.category')}><SelectValue placeholder={t('coupon.category')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('admin4.support.allCategories')}</SelectItem>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>{t(`support.cat.${c}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && tickets.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {loading && tickets.length === 0 ? (
        <SkeletonRows label={t('common.loading')} rows={6} />
      ) : error && tickets.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : tickets.length === 0 ? (
        <EmptyArt kind="heart" title={t('support.empty')} sub={t('support.admin.subtitle')}
          action={search || statusFilter || categoryFilter ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setStatusFilter(''); setCategoryFilter(''); setVisible(50) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined} />
      ) : (
        <>
        <RowList label={t('support.admin.title')}>
          {[...tickets]
            .sort((a, b) => {
              const rank = (x: AdminTicket) => x.status === 'OPEN' ? 0 : x.status === 'IN_PROGRESS' ? 1 : 2
              return rank(a) - rank(b) || String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''))
            })
            .slice(0, visible)
            .map((tk) => (
              <RichRow
                key={tk.id}
                avatarText={tk.user?.name || '?'}
                avatarTone={tk.status === 'OPEN' ? 'lime' : tk.status === 'RESOLVED' || tk.status === 'CLOSED' ? 'sage' : 'mint'}
                title={tk.subject}
                sub={`${tk.user?.name || '—'} · ${tk.user?.email || ''} · ${t(`support.cat.${tk.category}`)}${tk.priority && tk.priority !== 'NORMAL' ? ` · ${tk.priority}` : ''}`}
                right={(
                  <span className="flex shrink-0 flex-col items-end gap-1 text-end">
                    <StatusBadge status={tk.status} label={t(`support.status.${tk.status}`)} />
                    {(tk.status === 'OPEN' || tk.status === 'IN_PROGRESS') && <AgePill iso={tk.updatedAt} t={t} />}
                    <span className="text-sm tabular-nums text-sw-muted"><Freshness updatedAt={tk.updatedAt} /></span>
                  </span>
                )}
                onClick={() => setDetailId(tk.id)}
              />
            ))}
        </RowList>
        <LoadMore shown={Math.min(visible, tickets.length)} total={tickets.length}
          label={t('common.viewAll')} onMore={() => setVisible((v) => v + 50)} />
        </>
      )}

      <TicketDetailDialog
        ticketId={detailId}
        open={!!detailId}
        onOpenChange={(o) => !o && setDetailId(null)}
        onStatusChanged={load}
      />
    </div>
  )
}
