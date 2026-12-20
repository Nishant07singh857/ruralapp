'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { X, Send, Loader2, MessageCircle, Sparkles, ShieldAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { friendlyError } from '@/lib/friendly-error'

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  ts: number
}

const SUGGESTION_KEYS = ['chat.suggest1', 'chat.suggest2', 'chat.suggest3', 'chat.suggest4']

export function ChatWidget() {
  const t = useT()
  const isOpen = useAppStore((s) => s.isChatOpen)
  const setOpen = useAppStore((s) => s.setChatOpen)
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  // Patient/family phone: no floating launcher on any screen (owner:
  // kuch overlap nahi) — chat lives in the More sheet + avatar menu.
  const hidePhoneLauncher = true // all roles: phone chat via avatar menu / More sheet, no floating overlap
  const [messages, setMessages] = React.useState<ChatMessage[]>([])
  const [input, setInput] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)
  // Phone FAB behaviour (premium-app pattern): a compact 48px circle
  // parked above the bottom nav that slides/fades away while scrolling
  // down so it never sits on content, and returns on scroll-up, at the
  // top, or at the end of the page. Desktop pill is always visible.
  // Reduced-motion users never lose the launcher (no auto-hide).
  const [fabHidden, setFabHidden] = React.useState(false)
  const lastScrollY = React.useRef(0)

  React.useEffect(() => {
    setFabHidden(false)
    lastScrollY.current = 0
  }, [view, isOpen])

  React.useEffect(() => {
    if (isOpen) return
    const onScroll = (e: Event) => {
      const el = e.target
      if (!(el instanceof HTMLElement) || el.id !== 'main-content') return
      if (window.innerWidth >= 600 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setFabHidden(false)
        return
      }
      const y = el.scrollTop
      const dy = y - lastScrollY.current
      const atBottom = y + el.clientHeight >= el.scrollHeight - 24
      if (y < 48 || atBottom) {
        setFabHidden(false)
        lastScrollY.current = y
      } else if (dy > 6) {
        setFabHidden(true)
        lastScrollY.current = y
      } else if (dy < -6) {
        setFabHidden(false)
        lastScrollY.current = y
      }
    }
    const onResize = () => {
      if (window.innerWidth >= 600) setFabHidden(false)
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', onResize)
    }
  }, [isOpen])

  // Seed welcome message on open
  React.useEffect(() => {
    if (isOpen && messages.length === 0) {
      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          content: t('chat.welcome'),
          ts: Date.now(),
        },
      ])
    }
  }, [isOpen, t, messages.length])

  // Auto-scroll on new messages
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, loading])

  const send = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || loading) return
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', content: trimmed, ts: Date.now() }
    setMessages((m) => [...m, userMsg])
    setInput('')
    setLoading(true)
    try {
      const payload = {
        messages: [...messages, userMsg].map((m) => ({ role: m.role, content: m.content })),
      }
      const res = await api.post<{ reply: string; errorCode?: string }>('/support/chat', payload)
      const content = res.errorCode === 'AI_PROVIDER_NOT_CONFIGURED' ? t('chat.aiNotConfigured') : res.reply
      const aiMsg: ChatMessage = { id: `a-${Date.now()}`, role: 'assistant', content, ts: Date.now() }
      setMessages((m) => [...m, aiMsg])
    } catch (e: any) {
      const content =
        e?.status === 401 || e?.code === 'UNAUTHORIZED'
          ? t('chat.loginRequired')
          : e?.code === 'AI_CONSENT_REQUIRED' || e?.status === 403
            ? t('chat.aiConsentRequired')
            : `Sorry, I couldn't connect right now. ${friendlyError(e)}`
      setMessages((m) => [
        ...m,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content,
          ts: Date.now(),
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        onFocus={() => setFabHidden(false)}
        aria-hidden={fabHidden || undefined}
        tabIndex={fabHidden ? -1 : 0}
        className={cn(
          // Parked one gap above the fixed bottom nav (nav token +
          // safe-area), never on top of it; >=600px there is no bottom
          // nav, so it rests in the corner as a labelled pill.
          'fixed bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] left-[max(1rem,env(safe-area-inset-left))] z-40 size-12 items-center justify-center gap-2 rounded-full bg-sw-forest text-sw-cream shadow-[var(--shadow-float)] ring-1 ring-white/25 outline-none hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:transition-[transform,opacity,background-color] motion-safe:duration-200 motion-safe:active:scale-95 min-[600px]:bottom-6 min-[600px]:left-6 min-[600px]:h-12 min-[600px]:w-auto min-[600px]:px-5',
          hidePhoneLauncher ? 'hidden min-[600px]:inline-flex min-[840px]:hidden' : 'inline-flex min-[840px]:hidden',
          fabHidden && 'max-[599px]:pointer-events-none max-[599px]:translate-y-3 max-[599px]:scale-90 max-[599px]:opacity-0'
        )}
        aria-label={t('chat.open')}
      >
        <MessageCircle className="h-6 w-6 shrink-0" aria-hidden />
        <span className="hidden text-base font-semibold min-[600px]:inline">{t('chat.open')}</span>
        <Sparkles className="hidden h-4 w-4 text-sw-lime min-[600px]:block" aria-hidden />
      </button>
    )
  }

  return (
    <div className="fixed bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] left-[max(1rem,env(safe-area-inset-left))] right-[max(1rem,env(safe-area-inset-right))] z-40 max-w-md animate-slide-up-fade min-[600px]:bottom-6 min-[600px]:left-6 min-[600px]:right-auto min-[600px]:w-96">
      <div className="flex flex-col overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card shadow-[var(--shadow-float)]" style={{ height: 'min(70dvh, 32rem, calc(100dvh - var(--sw-bottom-nav-h) - env(safe-area-inset-bottom) - 6.5rem))' }}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-sw-forest px-4 py-2 text-sw-cream">
          <div className="flex items-center gap-2">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/12 text-sw-lime">
              <Sparkles className="h-5 w-5" aria-hidden />
            </div>
            <div className="leading-tight">
              <div className="text-base font-semibold leading-snug">{t('chat.title')}</div>
              <div className="text-sm leading-snug text-sw-cream/80">{t('chat.subtitle')}</div>
            </div>
          </div>
          <button
            onClick={() => setOpen(false)}
            aria-label={t('common.close')}
            className="-me-2 grid size-12 shrink-0 place-items-center rounded-full outline-none hover:bg-white/12 focus-visible:ring-[3px] focus-visible:ring-sw-lime/70"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-3 bg-muted/30">
          {messages.map((m) => (
            <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-base leading-snug whitespace-pre-wrap break-words',
                  m.role === 'user'
                    ? 'bg-sw-forest text-sw-cream rounded-br-sm'
                    : 'bg-sw-card border border-sw-hairline text-sw-ink rounded-bl-sm'
                )}
              >
                {m.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-sw-hairline bg-sw-card px-3.5 py-2.5 text-base text-sw-muted">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t('pubv2.loading')}
              </div>
            </div>
          )}

          {/* Suggestions */}
          {messages.length <= 1 && !loading && (
            <div className="space-y-1.5 pt-1">
              <div className="px-1 text-sm font-semibold text-sw-muted">{t('chat.tryAsking')}</div>
              {SUGGESTION_KEYS.map((k) => { const s = t(k); return (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="flex min-h-12 w-full items-center rounded-2xl border border-sw-hairline bg-sw-card px-4 py-2 text-start text-base leading-snug text-sw-ink outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                >
                  {s}
                </button>
              )})}
            </div>
          )}
        </div>

        {/* Disclaimer */}
        <div className="flex items-start gap-1.5 border-t border-sw-hairline bg-sw-sage px-4 py-2 text-sm leading-snug text-sw-ink">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-sw-olive" aria-hidden />
          <span>{t('chat.disclaimer')}</span>
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(input)
          }}
          className="flex items-end gap-2 border-t border-sw-hairline bg-sw-card p-2"
        >
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('chat.placeholder')}
            rows={1}
            className="max-h-24 min-h-12 resize-none rounded-2xl text-base"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send(input)
              }
            }}
          />
          <Button type="submit" size="icon" disabled={loading || !input.trim()} aria-label={t('chat.send')}>
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </div>
    </div>
  )
}
