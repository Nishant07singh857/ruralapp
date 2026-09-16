'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import {
  HeartPulse, Bell, Search, MessageCircle, Globe, LogOut, User, Moon, Sun,
  ChevronDown, ShieldAlert, WifiOff,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

interface NotificationItem {
  id: string
  type: string
  title: string
  message: string
  read: boolean
  createdAt: string
}

export function Topbar() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setSession = useAppStore((s) => s.setSession)
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const setChatOpen = useAppStore((s) => s.setChatOpen)
  const setView = useAppStore((s) => s.setView)
  const setNotificationsOpen = useAppStore((s) => s.setNotificationsOpen)

  const [notifications, setNotifications] = React.useState<NotificationItem[]>([])
  const [unread, setUnread] = React.useState(0)
  const [isOnline, setIsOnline] = React.useState(true)

  const refresh = React.useCallback(async () => {
    try {
      const res = await api.get<{ items: NotificationItem[]; unread: number }>('/notifications')
      setNotifications(res.items)
      setUnread(res.unread)
    } catch {
      // silent
    }
  }, [])

  React.useEffect(() => {
    refresh()
    const interval = setInterval(refresh, 20000)
    return () => clearInterval(interval)
  }, [refresh])

  // Online/offline
  React.useEffect(() => {
    const update = () => setIsOnline(navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // Notifications via custom events (from socket)
  React.useEffect(() => {
    const handler = () => refresh()
    window.addEventListener('swasth:order-status', handler as EventListener)
    window.addEventListener('swasth:request-new', handler as EventListener)
    window.addEventListener('swasth:request-response', handler as EventListener)
    return () => {
      window.removeEventListener('swasth:order-status', handler as EventListener)
      window.removeEventListener('swasth:request-new', handler as EventListener)
      window.removeEventListener('swasth:request-response', handler as EventListener)
    }
  }, [refresh])

  if (!session) return null

  const initials = session.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()

  const markAllRead = async () => {
    try {
      await api.patch('/notifications', {})
      await refresh()
      toast.success('All marked as read')
    } catch (e: any) {
      toast.error(e.message)
    }
  }
  const markRead = async (id: string) => {
    try {
      await api.post(`/notifications/${id}/read`, {})
      refresh()
    } catch {}
  }

  const logout = () => {
    setSession(null)
    toast.success('Logged out')
  }

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next === 'dark')
    }
  }

  return (
    <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex items-center gap-3 px-4 h-14">
        {/* Mobile logo */}
        <div className="md:hidden flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
            <HeartPulse className="h-4 w-4" />
          </div>
          <span className="font-semibold">{t('app.name')}</span>
        </div>

        {/* Search bar (desktop) — only patients */}
        {session.role === 'PATIENT' && (
          <button
            onClick={() => setView('find-medicine')}
            className="hidden md:flex items-center gap-2 h-9 px-3 rounded-md border border-input bg-muted/40 hover:bg-muted text-sm text-muted-foreground w-72"
            aria-label="Search medicines"
          >
            <Search className="h-4 w-4" />
            <span>{t('common.search.placeholder')}</span>
          </button>
        )}

        <div className="flex-1" />

        {/* Online status */}
        {!isOnline && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
            <WifiOff className="h-3.5 w-3.5" /> Offline
          </span>
        )}

        {/* Language toggle */}
        <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} className="hidden sm:inline-flex">
          <Globe className="h-4 w-4 mr-1.5" />
          {lang === 'en' ? 'हिंदी' : 'English'}
        </Button>

        {/* Theme toggle */}
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        {/* AI chat */}
        <Button variant="outline" size="sm" onClick={() => setChatOpen(true)} className="hidden sm:inline-flex">
          <MessageCircle className="h-4 w-4 mr-1.5" />
          {t('chat.title')}
        </Button>

        {/* Notifications */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
              <Bell className="h-4.5 w-4.5" />
              {unread > 0 && (
                <span className="absolute top-1 right-1 inline-flex items-center justify-center text-[10px] rounded-full bg-destructive text-destructive-foreground h-4 min-w-4 px-1">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <div className="flex items-center justify-between px-3 py-2 border-b">
              <div className="font-semibold text-sm">{t('notif.title')}</div>
              {unread > 0 && (
                <button onClick={markAllRead} className="text-xs text-primary hover:underline">
                  {t('notif.markAllRead')}
                </button>
              )}
            </div>
            <ScrollArea className="h-80">
              {notifications.length === 0 ? (
                <div className="p-4 text-sm text-muted-foreground text-center">{t('notif.empty')}</div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => markRead(n.id)}
                    className={cn(
                      'w-full text-left px-3 py-2.5 border-b last:border-b-0 hover:bg-accent transition',
                      !n.read && 'bg-primary/5'
                    )}
                  >
                    <div className="flex items-start gap-2">
                      {!n.read && <span className="mt-1.5 h-2 w-2 rounded-full bg-primary shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm truncate">{n.title}</div>
                        <div className="text-xs text-muted-foreground line-clamp-2">{n.message}</div>
                        <div className="text-[10px] text-muted-foreground mt-1">
                          {new Date(n.createdAt).toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </ScrollArea>
          </PopoverContent>
        </Popover>

        {/* User menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-2 pl-1.5 pr-2">
              <Avatar className="h-7 w-7">
                <AvatarFallback className="bg-primary/10 text-primary text-xs">{initials}</AvatarFallback>
              </Avatar>
              <span className="hidden sm:inline text-sm">{session.name.split(' ')[0]}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-sm">
              <div className="flex flex-col gap-0.5">
                <span>{session.name}</span>
                <span className="text-xs text-muted-foreground font-normal">{session.email}</span>
                <Badge variant="outline" className="w-fit text-xs mt-1 capitalize">
                  {t(`role.${session.role}`)}
                </Badge>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setView('home' as any)}>
              <User className="h-4 w-4 mr-2" /> Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setChatOpen(true)}>
              <MessageCircle className="h-4 w-4 mr-2" /> {t('chat.title')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive">
              <LogOut className="h-4 w-4 mr-2" /> {t('common.logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
