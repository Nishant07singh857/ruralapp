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
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Headphones, PlusCircle, RefreshCw, Send, MessageSquare, ChevronRight,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Freshness,
} from '@/components/app/common/states'
import { useRealtimeSocket } from '@/components/app/realtime-provider'
import { toast } from 'sonner'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'

const CATEGORIES = ['ORDER', 'PHARMACY', 'DOCTOR', 'PAYMENT', 'DELIVERY', 'ACCOUNT', 'PRESCRIPTION', 'REFUND'] as const
type Category = typeof CATEGORIES[number]

interface Message {
  id: string
  ticketId: string
  senderId: string | null
  senderRole: string | null
  content: string
  createdAt: string
}

interface TicketSla {
  priority: string
  firstResponseDueAt: string
  resolutionDueAt: string
  firstRespondedAt: string | null
  firstResponseStatus: string
  resolutionStatus: string
  breached: boolean
  escalationLevel: number
}

interface Ticket {
  id: string
  category: string
  subject: string
  description: string | null
  status: string
  priority: string
  orderId: string | null
  createdAt: string
  updatedAt: string
  sla?: TicketSla
  messages?: Message[]
}

// Hindi-first SLA line (pending i18n keys, worker B): when the patient can
// expect a first reply / resolution, or that it was escalated.
function slaLine(ticket: Ticket): string | null {
  const sla = ticket.sla
  if (!sla || ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') return null
  if (sla.escalationLevel > 0 || sla.breached) {
    return 'देरी के लिए क्षमा करें — आपकी शिकायत वरिष्ठ टीम को भेज दी गई है'
  }
  if (!sla.firstRespondedAt) {
    return `पहला जवाब ${new Date(sla.firstResponseDueAt).toLocaleString()} तक मिलेगा`
  }
  return `समाधान ${new Date(sla.resolutionDueAt).toLocaleString()} तक अपेक्षित है`
}

// Last-message preview object from list endpoint
interface TicketListItem extends Ticket {
  messages?: Message[]
}

function relTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  const hours = Math.floor(mins / 60)
  const days = Math.floor(hours / 24)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m`
  if (hours < 24) return `${hours}h`
  if (days < 30) return `${days}d`
  return new Date(iso).toLocaleDateString()
}

// ---------------- Ticket detail dialog ----------------
function TicketDetailDialog({
  ticketId, open, onOpenChange,
}: { ticketId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useT()
  const socket = useRealtimeSocket()
  const [ticket, setTicket] = React.useState<Ticket | null>(null)
  const [messages, setMessages] = React.useState<Message[]>([])
  const [loading, setLoading] = React.useState(false)
  const [reply, setReply] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)

  const load = React.useCallback(async () => {
    if (!ticketId) return
    setLoading(true)
    try {
      const data = await api.get<{ ticket: Ticket }>(`/support/tickets/${ticketId}`)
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
      // Refresh messages + ticket
      load()
    }
    socket.on('ticket:message', handler)
    return () => {
      socket.off('ticket:message', handler)
    }
  }, [socket, open, ticketId, load])

  // Auto-scroll to bottom when messages change
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages])

  const send = async () => {
    if (!ticketId || !reply.trim()) return
    setSending(true)
    try {
      await api.post(`/support/tickets/${ticketId}/messages`, { content: reply.trim() })
      setReply('')
      await load()
      toast.success(t('support.sent'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSending(false)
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
            {ticket && <span className="text-[13px] text-muted-foreground">• {t('support.opened')} {new Date(ticket.createdAt).toLocaleDateString()}</span>}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : ticket ? (
          <div className="space-y-3">
            {slaLine(ticket) && (
              <div className="rounded-md bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                {slaLine(ticket)}
              </div>
            )}
            {ticket.description && (
              <div className="rounded-md bg-muted/30 px-3 py-2 text-sm">
                <div className="text-[13px] text-muted-foreground mb-0.5">{t('support.description')}</div>
                {ticket.description}
              </div>
            )}

            <div ref={scrollRef} className="max-h-[45vh] overflow-y-auto space-y-2 pr-1">
              {messages.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-4">{t('support.empty')}</div>
              ) : (
                messages.map((m) => {
                  const mine = m.senderRole === 'USER'
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-lg px-3 py-2 ${mine ? 'bg-primary text-primary-foreground' : 'bg-muted/60'}`}>
                        <div className="text-[13px] opacity-80 mb-0.5">
                          {m.senderRole === 'USER' ? t('support.you') : m.senderRole === 'AGENT' ? t('support.agent') : m.senderRole === 'AI' ? t('support.ai') : '—'}
                        </div>
                        <div className="text-sm whitespace-pre-wrap">{m.content}</div>
                        <div className="text-[13px] opacity-70 mt-1">{new Date(m.createdAt).toLocaleString()}</div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {ticket.status === 'CLOSED' ? (
              <div className="text-center text-xs text-muted-foreground bg-muted/30 rounded-md py-2">{t('pat.ticketClosed')}</div>
            ) : (
              <div className="flex items-end gap-2 border-t pt-3">
                <Textarea
                  rows={2}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={t('support.replyPlaceholder')}
                  aria-label={t('support.replyPlaceholder')}
                  className="resize-none"
                  maxLength={4000}
                />
                <Button size="icon" className="min-h-12 min-w-12 shrink-0" onClick={send} disabled={sending || !reply.trim()} aria-label={t('support.send')}>
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        ) : (
          <EmptyState icon={Headphones} title={t('pat.ticketNotFound')} />
        )}
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Support view ----------------
export function SupportView() {
  const t = useT()
  const [tickets, setTickets] = React.useState<TicketListItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [createOpen, setCreateOpen] = React.useState(false)
  const [detailId, setDetailId] = React.useState<string | null>(null)

  // Create form
  const [category, setCategory] = React.useState<Category>('ORDER')
  const [subject, setSubject] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [orderId, setOrderId] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: TicketListItem[] }>('/support/tickets')
      setTickets(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const resetForm = () => {
    setCategory('ORDER')
    setSubject('')
    setDescription('')
    setOrderId('')
  }

  const submit = async () => {
    if (!subject.trim()) {
      toast.error(t('pat.subjectRequired'))
      return
    }
    setSubmitting(true)
    try {
      await api.post('/support/tickets', {
        category,
        subject: subject.trim(),
        description: description.trim() || undefined,
        orderId: orderId.trim() || undefined,
      })
      toast.success(t('support.created'))
      setCreateOpen(false)
      resetForm()
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Headphones className="h-5 w-5 text-primary" />
            {t('support.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('support.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button size="sm" onClick={() => { resetForm(); setCreateOpen(true) }}>
            <PlusCircle className="h-4 w-4" />
            {t('support.create')}
          </Button>
        </div>
      </div>

      {tickets.length === 0 ? (
        <EmptyState
          icon={Headphones}
          title={t('support.empty')}
          message={t('support.subtitle')}
          actionLabel={t('support.create')}
          onAction={() => { resetForm(); setCreateOpen(true) }}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {tickets.map((tk) => {
            const last = Array.isArray(tk.messages) && tk.messages.length > 0 ? tk.messages[0] : null
            return (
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
                  {last && (
                    <div className="text-[13px] text-muted-foreground line-clamp-2">
                      <span className="font-medium text-foreground">
                        {last.senderRole === 'USER' ? t('support.you') : last.senderRole === 'AGENT' ? t('support.agent') : t('support.ai')}:
                      </span>{' '}
                      {last.content}
                    </div>
                  )}
                  {slaLine(tk) && (
                    <div className="text-[13px] text-muted-foreground">{slaLine(tk)}</div>
                  )}
                  <div className="flex items-center justify-between text-[13px] text-muted-foreground pt-1 border-t border-border/40">
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" />
                      {t('support.opened')} {new Date(tk.createdAt).toLocaleDateString()}
                    </span>
                    <Freshness updatedAt={tk.updatedAt} />
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) resetForm() }}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-primary" />
              {t('support.createTicket')}
            </DialogTitle>
            <DialogDescription>{t('support.subtitle')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t('support.category')}</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>{t(`support.cat.${c}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="support-subject">{t('support.subject')}</Label>
              <Input
                value={subject}
                maxLength={200}
                onChange={(e) => setSubject(e.target.value)}
                id="support-subject"
                placeholder={t('support.subject')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="support-description">{t('support.description')}</Label>
              <Textarea
                rows={5}
                value={description}
                maxLength={4000}
                onChange={(e) => setDescription(e.target.value)}
                id="support-description"
                placeholder={t('support.description')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="support-order-id">{t('support.orderId')}</Label>
              <Input
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                id="support-order-id"
                placeholder="ORD-XXXXXX (optional)"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCreateOpen(false); resetForm() }}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submit} disabled={submitting || !subject.trim()}>
              {submitting ? t('common.loading') : t('support.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AiOpsPanel variant="support" />

      {/* Detail dialog */}
      <TicketDetailDialog
        ticketId={detailId}
        open={!!detailId}
        onOpenChange={(o) => !o && setDetailId(null)}
      />
    </div>
  )
}
