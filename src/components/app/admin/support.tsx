'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { AvatarFallback } from '@/components/ui/avatar'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  Headphones, RefreshCw, Send, Search, User, ChevronRight,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Freshness,
} from '@/components/app/common/states'
import { useRealtimeSocket } from '@/components/app/realtime-provider'
import { toast } from 'sonner'

const CATEGORIES = ['ORDER', 'PHARMACY', 'DOCTOR', 'PAYMENT', 'DELIVERY', 'ACCOUNT', 'PRESCRIPTION', 'REFUND']
const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
}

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
  const socket = useRealtimeSocket()
  const [ticket, setTicket] = React.useState<AdminTicket | null>(null)
  const [messages, setMessages] = React.useState<Message[]>([])
  const [loading, setLoading] = React.useState(false)
  const [reply, setReply] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [updatingStatus, setUpdatingStatus] = React.useState(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)

  const load = React.useCallback(async () => {
    if (!ticketId) return
    setLoading(true)
    try {
      const data = await api.get<{ ticket: AdminTicket & { messages: Message[] } }>(`/support/tickets/${ticketId}`)
      setTicket(data.ticket)
      setMessages(data.ticket.messages || [])
    } catch (e: any) {
      toast.error(e.message)
      onOpenChange(false)
    } finally {
      setLoading(false)
    }
  }, [ticketId, onOpenChange])

  React.useEffect(() => {
    if (open && ticketId) load()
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
    if (!ticketId || !reply.trim()) return
    setSending(true)
    try {
      await api.post(`/support/tickets/${ticketId}/messages`, { content: reply.trim() })
      setReply('')
      await load()
      onStatusChanged()
      toast.success(t('support.sent'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSending(false)
    }
  }

  const updateStatus = async (status: string) => {
    if (!ticketId || !ticket) return
    setUpdatingStatus(true)
    try {
      await api.patch(`/support/tickets/${ticketId}`, { status })
      toast.success(t('admin4.support.statusChanged', { status }))
      await load()
      onStatusChanged()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setUpdatingStatus(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-[1.75rem] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-medium tracking-tight text-sw-forest">
            <Headphones className="h-5 w-5 text-sw-olive" />
            {ticket?.subject || t('pat2.support.ticket')}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2 flex-wrap">
            {ticket && <StatusBadge status={ticket.status} label={t(`support.status.${ticket.status}`)} />}
            {ticket && <Badge variant="outline" className="text-[13px]">{t(`support.cat.${ticket.category}`)}</Badge>}
            {ticket?.user && (
              <span className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                • <User className="h-3 w-3" /> {ticket.user.name} ({ticket.user.email})
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 text-center text-base text-sw-muted">{t('common.loading')}</div>
        ) : ticket ? (
          <div className="space-y-3">
            {ticket.description && (
              <div className="rounded-[1.25rem] bg-sw-sage px-3 py-2 text-base">
                <div className="text-[13px] text-sw-muted mb-0.5">{t('support.description')}</div>
                {ticket.description}
              </div>
            )}

            <div ref={scrollRef} className="max-h-[40vh] overflow-y-auto space-y-2 pr-1">
              {messages.length === 0 ? (
                <div className="text-center text-base text-sw-muted py-4">{t('support.empty')}</div>
              ) : (
                messages.map((m) => {
                  const mine = m.senderRole === 'AGENT'
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[88%] rounded-[1.25rem] px-4 py-3 sm:max-w-[75%] ${mine ? 'rounded-ee-md bg-sw-forest text-sw-cream' : 'rounded-es-md bg-sw-sage text-sw-ink'}`}>
                        <div className={`mb-0.5 text-[13px] font-semibold ${mine ? 'text-sw-lime' : 'text-sw-forest'}`}>
                          {m.senderRole === 'USER' ? t('support.user') : m.senderRole === 'AGENT' ? t('support.agent') : m.senderRole === 'AI' ? t('support.ai') : '—'}
                        </div>
                        <div className="whitespace-pre-wrap break-words text-base leading-relaxed">{m.content}</div>
                        <div className={`mt-1 text-[13px] tabular-nums ${mine ? 'text-sw-cream/80' : 'text-sw-muted'}`}>{new Date(m.createdAt).toLocaleString()}</div>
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
                onChange={(e) => setReply(e.target.value)}
                placeholder={t('support.replyAsAgent')}
                aria-label={t('support.replyAsAgent')}
                className="min-h-14 resize-none rounded-[1.25rem] bg-sw-card px-4 py-3 text-base"
                maxLength={4000}
              />
              <Button size="icon" onClick={send} disabled={sending || !reply.trim()} aria-label={t('support.send')} className="shrink-0 bg-sw-lime text-sw-forest hover:bg-sw-mint">
                <Send className="size-5 rtl:-scale-x-100" aria-hidden="true" />
              </Button>
            </div>

            {/* Status update */}
            <div className="border-t pt-3">
              <div className="flex items-center gap-2 mb-2">
                <Label className="text-[13px]">{t('support.updateStatus')}:</Label>
                {ticket.status !== 'CLOSED' && (
                  <Badge variant="outline" className="text-[13px]">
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
                      disabled={updatingStatus}
                    >
                      {t(`support.status.${s}`)}
                    </Button>
                  )
                })}
              </div>
            </div>
          </div>
        ) : (
          <EmptyState icon={Headphones} title={t('pat.ticketNotFound')} />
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

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set('status', statusFilter)
      if (categoryFilter) params.set('category', categoryFilter)
      if (search) params.set('search', search)
      const data = await api.get<{ items: AdminTicket[] }>(`/admin/support/tickets${params.toString() ? `?${params.toString()}` : ''}`)
      setTickets(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [statusFilter, categoryFilter, search])

  React.useEffect(() => { load() }, [load])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  // Stats
  const stats = {
    total: tickets.length,
    open: tickets.filter((t) => t.status === 'OPEN').length,
    inProgress: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
    resolved: tickets.filter((t) => t.status === 'RESOLVED').length,
  }

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.support.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('support.admin.title')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('support.admin.subtitle')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-6xl font-medium tabular-nums tracking-tight text-sw-forest">{stats.open}</span><span className="text-lg text-sw-muted">{t('admin4.support.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-sage">
          <div className="text-[13px] text-sw-muted">{t('order.total')}</div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{stats.total}</div>
        </CardContent></Card>
        <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest">
          <div className="text-[13px] font-medium">{t('support.status.OPEN')}</div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{stats.open}</div>
        </CardContent></Card>
        <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest">
          <div className="text-[13px] font-medium">{t('support.status.IN_PROGRESS')}</div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{stats.inProgress}</div>
        </CardContent></Card>
        <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest">
          <div className="text-[13px] font-medium">{t('support.status.RESOLVED')}</div>
          <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{stats.resolved}</div>
        </CardContent></Card>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="relative">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.support.searchBySubject')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.support.searchTickets')}
          />
        </div>
        <Select value={statusFilter || 'ALL'} onValueChange={(v) => setStatusFilter(v === 'ALL' ? '' : v)}>
          <SelectTrigger className="w-full rounded-full bg-sw-card px-5 text-base" aria-label={t('support.status')}><SelectValue placeholder={t('support.status')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('admin4.orders.allStatuses')}</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>{t(`support.status.${s}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={categoryFilter || 'ALL'} onValueChange={(v) => setCategoryFilter(v === 'ALL' ? '' : v)}>
          <SelectTrigger className="w-full rounded-full bg-sw-card px-5 text-base" aria-label={t('coupon.category')}><SelectValue placeholder={t('coupon.category')} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t('admin4.support.allCategories')}</SelectItem>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>{t(`support.cat.${c}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {tickets.length === 0 ? (
        <EmptyState icon={Headphones} title={t('support.empty')} message={t('support.admin.subtitle')} />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tickets.map((tk) => (
              <Card
                key={tk.id}
                role="button"
                tabIndex={0}
                onClick={() => setDetailId(tk.id)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setDetailId(tk.id)}
                className="pressable cursor-pointer transition-colors hover:border-sw-olive/60 hover:bg-sw-sage/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                <CardContent className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[13px]">{t(`support.cat.${tk.category}`)}</Badge>
                      <StatusBadge status={tk.status} label={t(`support.status.${tk.status}`)} />
                    </div>
                    <ChevronRight className="h-4 w-4 text-sw-muted" />
                  </div>
                  <div className="line-clamp-2 break-words text-lg font-semibold text-sw-forest">{tk.subject}</div>
                  <div className="break-words text-base text-sw-muted">{tk.user?.name} • <span className="break-all">{tk.user?.email}</span></div>
                  <div className="text-[13px] text-sw-muted pt-1 border-t border-sw-hairline">
                    <Freshness updatedAt={tk.updatedAt} />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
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
