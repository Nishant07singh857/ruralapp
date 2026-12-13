'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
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
      toast.success(`Status → ${status}`)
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
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Headphones className="h-5 w-5 text-primary" />
            {ticket?.subject || 'Ticket'}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2 flex-wrap">
            {ticket && <StatusBadge status={ticket.status} label={t(`support.status.${ticket.status}`)} />}
            {ticket && <Badge variant="outline" className="text-[13px]">{t(`support.cat.${ticket.category}`)}</Badge>}
            {ticket?.user && (
              <span className="text-[13px] text-muted-foreground inline-flex items-center gap-1">
                • <User className="h-3 w-3" /> {ticket.user.name} ({ticket.user.email})
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : ticket ? (
          <div className="space-y-3">
            {ticket.description && (
              <div className="rounded-md bg-muted/30 px-3 py-2 text-sm">
                <div className="text-[13px] text-muted-foreground mb-0.5">{t('support.description')}</div>
                {ticket.description}
              </div>
            )}

            <div ref={scrollRef} className="max-h-[40vh] overflow-y-auto space-y-2 pr-1">
              {messages.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-4">{t('support.empty')}</div>
              ) : (
                messages.map((m) => {
                  const mine = m.senderRole === 'AGENT'
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-lg px-3 py-2 ${mine ? 'bg-primary text-primary-foreground' : 'bg-muted/60'}`}>
                        <div className="text-[13px] opacity-80 mb-0.5">
                          {m.senderRole === 'USER' ? t('support.user') : m.senderRole === 'AGENT' ? t('support.agent') : m.senderRole === 'AI' ? t('support.ai') : '—'}
                        </div>
                        <div className="text-sm whitespace-pre-wrap">{m.content}</div>
                        <div className="text-[13px] opacity-70 mt-1">{new Date(m.createdAt).toLocaleString()}</div>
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
                className="resize-none"
                maxLength={4000}
              />
              <Button size="icon" onClick={send} disabled={sending || !reply.trim()} aria-label={t('support.send')}>
                <Send className="h-4 w-4" />
              </Button>
            </div>

            {/* Status update */}
            <div className="border-t pt-3">
              <div className="flex items-center gap-2 mb-2">
                <Label className="text-xs">{t('support.updateStatus')}:</Label>
                {ticket.status !== 'CLOSED' && (
                  <Badge variant="outline" className="text-[13px]">
                    Current: {t(`support.status.${ticket.status}`)}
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
          <EmptyState icon={Headphones} title="Ticket not found" />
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
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Headphones className="h-5 w-5 text-primary" />
            {t('support.admin.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('support.admin.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><CardContent className="p-4 bg-muted/30 rounded-lg">
          <div className="text-xs text-muted-foreground">Total</div>
          <div className="text-2xl font-semibold tabular-nums">{stats.total}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-secondary text-warning rounded-lg">
          <div className="text-xs opacity-80">{t('support.status.OPEN')}</div>
          <div className="text-2xl font-semibold tabular-nums">{stats.open}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-secondary text-success rounded-lg">
          <div className="text-xs opacity-80">{t('support.status.IN_PROGRESS')}</div>
          <div className="text-2xl font-semibold tabular-nums">{stats.inProgress}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4 bg-secondary text-success rounded-lg">
          <div className="text-xs opacity-80">{t('support.status.RESOLVED')}</div>
          <div className="text-2xl font-semibold tabular-nums">{stats.resolved}</div>
        </CardContent></Card>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search by subject…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search tickets"
          />
        </div>
        <Select value={statusFilter || 'ALL'} onValueChange={(v) => setStatusFilter(v === 'ALL' ? '' : v)}>
          <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>{t(`support.status.${s}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={categoryFilter || 'ALL'} onValueChange={(v) => setCategoryFilter(v === 'ALL' ? '' : v)}>
          <SelectTrigger><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All categories</SelectItem>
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
          {/* Desktop table */}
          <div className="hidden md:block rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last activity</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tickets.map((tk) => (
                  <TableRow
                    key={tk.id}
                    className="cursor-pointer hover:bg-muted/30"
                    onClick={() => setDetailId(tk.id)}
                  >
                    <TableCell className="font-medium max-w-[280px] truncate">{tk.subject}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Avatar className="h-7 w-7">
                          <AvatarFallback className="bg-primary/10 text-primary text-[13px]">
                            {initials(tk.user?.name || '?')}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{tk.user?.name || 'Unknown'}</div>
                          <div className="text-[13px] text-muted-foreground truncate">{tk.user?.email}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell><Badge variant="outline" className="text-[13px]">{t(`support.cat.${tk.category}`)}</Badge></TableCell>
                    <TableCell><StatusBadge status={tk.status} label={t(`support.status.${tk.status}`)} /></TableCell>
                    <TableCell><Freshness updatedAt={tk.updatedAt} /></TableCell>
                    <TableCell className="text-right">
                      <ChevronRight className="h-4 w-4 inline text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden grid sm:grid-cols-2 gap-3">
            {tickets.map((tk) => (
              <Card
                key={tk.id}
                role="button"
                tabIndex={0}
                onClick={() => setDetailId(tk.id)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setDetailId(tk.id)}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[13px]">{t(`support.cat.${tk.category}`)}</Badge>
                      <StatusBadge status={tk.status} label={t(`support.status.${tk.status}`)} />
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="font-medium text-sm truncate">{tk.subject}</div>
                  <div className="text-[13px] text-muted-foreground truncate">{tk.user?.name} • {tk.user?.email}</div>
                  <div className="text-[13px] text-muted-foreground pt-1 border-t border-border/40">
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
