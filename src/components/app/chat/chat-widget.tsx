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

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  ts: number
}

const SUGGESTIONS = [
  'Where is my order?',
  'Meri medicine kab aayegi?',
  'How do I upload a prescription?',
  'Find Telma 40 nearby',
  'I have chest pain',
]

export function ChatWidget() {
  const t = useT()
  const isOpen = useAppStore((s) => s.isChatOpen)
  const setOpen = useAppStore((s) => s.setChatOpen)
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const hidePhoneLauncher = view === 'home' && (session?.role === 'PATIENT' || session?.role === 'FAMILY_MEMBER')
  const [messages, setMessages] = React.useState<ChatMessage[]>([])
  const [input, setInput] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)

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
            : `Sorry, I couldn't connect right now. (${e.message})`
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
        onClick={() => setOpen(true)}
        className={`fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 md:bottom-6 md:left-6 z-40 ${hidePhoneLauncher ? 'hidden min-[600px]:inline-flex' : 'inline-flex'} items-center gap-2 rounded-full bg-primary text-primary-foreground shadow-lg px-4 py-3 hover:bg-primary/90 transition`}
        aria-label={t('chat.open')}
      >
        <MessageCircle className="h-5 w-5" />
        <span className="hidden sm:inline text-sm font-medium">{t('chat.open')}</span>
        <Sparkles className="h-3.5 w-3.5" />
      </button>
    )
  }

  return (
    <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 md:bottom-6 md:left-6 z-40 w-[calc(100vw-2rem)] sm:w-96 max-w-md animate-slide-up-fade">
      <div className="rounded-xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden" style={{ height: 'min(70dvh, 32rem)' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-primary text-primary-foreground">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-full bg-primary-foreground/15 flex items-center justify-center">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <div className="font-medium text-sm">{t('chat.title')}</div>
              <div className="text-[13px] opacity-80">{t('chat.subtitle')}</div>
            </div>
          </div>
          <button
            onClick={() => setOpen(false)}
            aria-label={t('common.close')}
            className="rounded-full hover:bg-primary-foreground/15 p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-3 bg-muted/30">
          {messages.map((m) => (
            <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap',
                  m.role === 'user'
                    ? 'bg-primary text-primary-foreground rounded-br-sm'
                    : 'bg-card border border-border rounded-bl-sm'
                )}
              >
                {m.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-card border border-border rounded-2xl rounded-bl-sm px-3 py-2 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
              </div>
            </div>
          )}

          {/* Suggestions */}
          {messages.length <= 1 && !loading && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[13px] uppercase tracking-wide text-muted-foreground px-1">Try asking</div>
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="block w-full text-left text-xs px-3 py-2 rounded-md border border-border bg-card hover:bg-accent transition"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Disclaimer */}
        <div className="px-3 py-1.5 text-[13px] text-warning bg-secondary border-t border-border flex items-center gap-1.5">
          <ShieldAlert className="h-3 w-3 shrink-0" />
          <span className="line-clamp-1">{t('chat.disclaimer')}</span>
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(input)
          }}
          className="p-2 border-t border-border bg-card flex items-end gap-2"
        >
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('chat.placeholder')}
            rows={1}
            className="resize-none max-h-24 text-sm"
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
