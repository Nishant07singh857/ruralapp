'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { ErrorState, LoadingState } from '@/components/design/states'
import {
  Headphones,
  PlusCircle,
  RefreshCw,
  Send,
  MessageSquare,
  ChevronRight,
  Clock,
} from 'lucide-react'
import { StatusBadge, Freshness } from '@/components/app/common/states'
import { useRealtimeSocket } from '@/components/app/realtime-provider'
import { toast } from 'sonner'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { EmptyArt, ListSearch, Segmented, ShowMore, SortSelect, fmtDate, fmtDateTime, statusLabel, tOr, useInFlightGuard, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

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

// Honest SLA line: when the patient can expect a first reply /
// resolution, or that it was escalated. Copy in pat2.support.* keys.
function slaLine(t: (key: string, vars?: Record<string, string | number>) => string, ticket: Ticket): string | null {
  const sla = ticket.sla
  if (!sla || ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') return null
  if (sla.escalationLevel > 0 || sla.breached) {
    return t('pat2.support.slaEscalated')
  }
  if (!sla.firstRespondedAt) {
    return t('pat2.support.slaFirstReply', { date: fmtDateTime(sla.firstResponseDueAt) })
  }
  return t('pat2.support.slaResolution', { date: fmtDateTime(sla.resolutionDueAt) })
}

// Last-message preview object from list endpoint
interface TicketListItem extends Ticket {
  messages?: Message[]
}

// Queue stages, derived from the ticket status only (presentation):
// Open → In progress → Resolved/Closed.
function TicketStages({ status, t }: { status: string; t: (k: string) => string }) {
  const stages = [
    { key: 'OPEN', label: t('support.status.OPEN') },
    { key: 'IN_PROGRESS', label: t('support.status.IN_PROGRESS') },
    {
      key: 'RESOLVED',
      label: status === 'CLOSED' ? t('support.status.CLOSED') : t('support.status.RESOLVED'),
    },
  ]
  const current = status === 'OPEN' ? 0 : status === 'IN_PROGRESS' ? 1 : 2
  return (
    <ol
      aria-label={t('support.status')}
      className="flex items-center gap-2 rounded-card bg-sw-sage px-4 py-3"
    >
      {stages.map((stage, i) => (
        <React.Fragment key={stage.key}>
          {i > 0 && (
            <li aria-hidden="true" className={`h-px min-w-4 flex-1 ${i <= current ? 'bg-sw-olive' : 'bg-sw-hairline'}`} />
          )}
          <li
            aria-current={i === current ? 'step' : undefined}
            className="flex shrink-0 items-center gap-2"
          >
            <span
              aria-hidden="true"
              className={
                i < current
                  ? 'size-3.5 rounded-full bg-sw-olive'
                  : i === current
                    ? 'size-3.5 rounded-full bg-sw-lime ring-2 ring-sw-olive'
                    : 'size-3.5 rounded-full border-2 border-sw-hairline bg-sw-card'
              }
            />
            <span
              className={
                i === current
                  ? 'text-sm font-semibold text-sw-forest'
                  : 'text-sm text-sw-muted'
              }
            >
              {stage.label}
            </span>
          </li>
        </React.Fragment>
      ))}
    </ol>
  )
}

// ---------------- Ticket detail dialog ----------------
function TicketDetailDialog({
  ticketId, open, onOpenChange,
}: { ticketId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useT()
  const guard = useInFlightGuard()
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
      setTicket(data.ticket || null)
      setMessages(Array.isArray(data.ticket?.messages) ? data.ticket.messages : [])
    } catch (e) {
      toast.error(friendlyError(e))
      if (!ticket) onOpenChange(false)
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
    if (!guard.tryStart('setSending')) return
    setSending(true)
    try {
      await api.post(`/support/tickets/${ticketId}/messages`, { content: reply.trim() })
      setReply('')
      await load()
      toast.success(t('support.sent'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSending'); setSending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!sending) onOpenChange(o) }}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-2xl sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <LocalizedDialogClose />
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest pe-12">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
              <Headphones className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 truncate">{ticket?.subject || t('pat2.support.ticket')}</span>
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            {ticket && <StatusBadge status={ticket.status} label={statusLabel(t, 'support.status', ticket.status)} />}
            {ticket && <Badge variant="secondary">{t(`support.cat.${ticket.category}`)}</Badge>}
            {ticket && (
              <span className="text-sm text-sw-muted">
                {t('support.opened')} {fmtDate(ticket.createdAt)}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <LoadingState label={t('common.loading')} rows={2} />
        ) : ticket ? (
          <div className="space-y-4">
            <TicketStages status={ticket.status} t={t} />
            {slaLine(t, ticket) && (
              <p className="flex items-start gap-2 rounded-card bg-sw-mint px-4 py-3 text-base leading-relaxed text-sw-forest">
                <Clock className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden="true" />
                {slaLine(t, ticket)}
              </p>
            )}
            {ticket.description && (
              <div className="rounded-card bg-sw-sage px-4 py-3">
                <p className="mb-1 text-sm font-medium text-sw-muted">{t('support.description')}</p>
                <p className="text-base leading-relaxed whitespace-pre-wrap">{ticket.description}</p>
              </div>
            )}

            <div ref={scrollRef} className="max-h-[45vh] space-y-3 overflow-y-auto pe-1">
              {messages.length === 0 ? (
                <p className="py-6 text-center text-base text-sw-muted">{t('support.empty')}</p>
              ) : (
                messages.map((m) => {
                  const mine = m.senderRole === 'USER'
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`min-w-0 max-w-[85%] rounded-card px-4 py-3 sm:max-w-[75%] ${
                          mine
                            ? 'rounded-ee-md bg-sw-forest text-sw-cream'
                            : 'rounded-es-md bg-sw-sage text-sw-ink'
                        }`}
                      >
                        <p className="mb-0.5 text-sm font-medium opacity-80">
                          {m.senderRole === 'USER' ? t('support.you') : m.senderRole === 'AGENT' ? t('support.agent') : m.senderRole === 'AI' ? t('support.ai') : '—'}
                        </p>
                        <p className="text-base leading-relaxed break-words whitespace-pre-wrap">{m.content}</p>
                        <p className="mt-1 text-sm opacity-70">{fmtDateTime(m.createdAt)}</p>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {ticket.status === 'CLOSED' ? (
              <p className="rounded-card bg-sw-sage px-4 py-3 text-center text-base text-sw-muted">
                {t('pat.ticketClosed')}
              </p>
            ) : (
              <div className="sticky bottom-0 flex items-end gap-2 border-t border-sw-hairline bg-card pt-4 pb-1">
                <Textarea
                  rows={2}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={t('support.replyPlaceholder')}
                  aria-label={t('support.replyPlaceholder')}
                  className="scroll-mb-24! min-h-14 resize-none rounded-card"
                  maxLength={4000}
                />
                <Button
                  size="icon"
                  className="shrink-0"
                  onClick={send}
                  aria-busy={sending || undefined}
                  disabled={sending || !reply.trim()}
                  aria-label={t('support.send')}
                >
                  <Send className="size-5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>
        ) : (
          <EmptyArt kind="heart"
           
            title={t('pat.ticketNotFound')}
            className="border-0 px-0 py-6"
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Support view ----------------
export function SupportView() {
  const t = useT()
  const guard = useInFlightGuard()
  const [tickets, setTickets] = React.useState<TicketListItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [createOpen, setCreateOpen] = React.useState(false)
  const [detailId, setDetailId] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [filter, setFilter] = React.useState<'all' | 'open' | 'done'>('all')
  const [sort, setSort] = React.useState('newest')
  const visible = useVisibleCount(12, `${search}|${filter}|${sort}`)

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
      setTickets(Array.isArray(data.items) ? data.items : [])
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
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
    if (!guard.tryStart('setSubmitting')) return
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
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  if (loading && tickets.length === 0) return <LoadingState label={t('common.loading')} />
  if (error && tickets.length === 0) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  const filtered = tickets
    .filter((tk) => {
      const done = tk.status === 'RESOLVED' || tk.status === 'CLOSED'
      if (filter === 'open' && done) return false
      if (filter === 'done' && !done) return false
      const q = search.trim().toLowerCase()
      return !q || `${tk.subject || ''} ${tk.category || ''} ${tk.status || ''} ${tk.description || ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'oldest'
      ? String(a.updatedAt || a.createdAt || '').localeCompare(String(b.updatedAt || b.createdAt || ''))
      : String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <Eyebrow>{t('pat2.support.eyebrow')}</Eyebrow>
          <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
            {t('support.title')}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
            {t('support.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="size-5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <ArrowButton
            onClick={() => { resetForm(); setCreateOpen(true) }}
            className="w-full justify-between sm:w-auto"
          >
            {t('support.create')}
          </ArrowButton>
        </div>
      </header>

      {error && tickets.length > 0 ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>{t('common.retry')}</Button>
        </p>
      ) : null}
      {tickets.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ListSearch value={search} onChange={setSearch}
              placeholder={tOr(t, 'pat2.support.search', 'Search tickets')}
              label={tOr(t, 'pat2.support.search', 'Search tickets')} />
            <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
              options={[
                { value: 'newest', label: tOr(t, 'pat2.common.sortNewest', 'Newest first') },
                { value: 'oldest', label: tOr(t, 'pat2.common.sortOldest', 'Oldest first') },
              ]} />
          </div>
          <Segmented
            options={[
              { value: 'all', label: t('pat2.orders.all'), badge: tickets.length || undefined },
              { value: 'open', label: t('support.status.OPEN'), badge: tickets.filter((tk) => tk.status !== 'RESOLVED' && tk.status !== 'CLOSED').length || undefined },
              { value: 'done', label: t('support.status.RESOLVED'), badge: tickets.filter((tk) => tk.status === 'RESOLVED' || tk.status === 'CLOSED').length || undefined },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as typeof filter)}
          />
        </>
      ) : null}
      {tickets.length === 0 ? (
        <EmptyArt kind="heart"
         
          title={t('support.empty')}
          sub={t('support.subtitle')}
          action={
            <ArrowButton onClick={() => { resetForm(); setCreateOpen(true) }}>
              {t('support.create')}
            </ArrowButton>
          }
        />
      ) : (
        <>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.slice(0, visible.count).map((tk) => {
            const last = Array.isArray(tk.messages) && tk.messages.length > 0 ? tk.messages[0] : null
            return (
              <Card
                key={tk.id}
                className="p-card p-rise relative transition-[color,background-color,border-color,transform] hover:border-sw-olive/50 motion-safe:active:scale-[0.99]"
              >
                <CardContent className="space-y-3 px-5 sm:px-6">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{t(`support.cat.${tk.category}`)}</Badge>
                      <StatusBadge status={tk.status} label={statusLabel(t, 'support.status', tk.status)} />
                    </div>
                    <ChevronRight className="size-5 shrink-0 text-sw-olive rtl:-scale-x-100" aria-hidden="true" />
                  </div>
                  <p className="break-words text-lg font-semibold text-sw-forest"><button type="button" onClick={() => setDetailId(tk.id)} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">{tk.subject}</button></p>
                  {last && (
                    <p className="line-clamp-2 text-base leading-relaxed text-sw-muted">
                      <span className="font-semibold text-sw-forest">
                        {last.senderRole === 'USER' ? t('support.you') : last.senderRole === 'AGENT' ? t('support.agent') : t('support.ai')}:
                      </span>{' '}
                      {last.content}
                    </p>
                  )}
                  {slaLine(t, tk) && (
                    <p className="flex items-start gap-2 text-base leading-relaxed font-medium text-sw-olive">
                      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      {slaLine(t, tk)}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-3 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                    <span className="inline-flex items-center gap-2">
                      <MessageSquare className="size-4 text-sw-olive" aria-hidden="true" />
                      {t('support.opened')} {fmtDate(tk.createdAt)}
                    </span>
                    <Freshness updatedAt={tk.updatedAt} />
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
        </>
      )}
      {tickets.length > 0 && filtered.length === 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setSearch(''); setFilter('all') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
      ) : null}
      <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={(o) => { if (submitting) return; setCreateOpen(o); if (!o) resetForm() }}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-md">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest pe-12">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
                <PlusCircle className="size-5" aria-hidden="true" />
              </span>
              {t('support.createTicket')}
            </DialogTitle>
            <DialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pat.supportReplyNote')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="support-category">{t('support.category')}</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
                <SelectTrigger id="support-category" aria-label={t('support.category')} className="w-full rounded-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>{t(`support.cat.${c}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="support-subject">{t('support.subject')}</Label>
              <Input
                value={subject}
                maxLength={200}
                onChange={(e) => setSubject(e.target.value)}
                id="support-subject"
                placeholder={t('support.subject')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="support-description">{t('support.description')}</Label>
              <Textarea
                rows={5}
                value={description}
                maxLength={4000}
                onChange={(e) => setDescription(e.target.value)}
                id="support-description"
                placeholder={t('support.description')}
                className="rounded-card"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="support-order-id">{t('support.orderId')}</Label>
              <Input
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                id="support-order-id"
                placeholder={t('pat2.support.orderPlaceholder')}
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => { setCreateOpen(false); resetForm() }}>
              {t('common.cancel')}
            </Button>
            <ArrowButton
              onClick={submit}
              disabled={submitting || !subject.trim()}
              className="justify-between sm:justify-center"
            >
              {submitting ? t('common.loading') : t('support.submit')}
            </ArrowButton>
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
