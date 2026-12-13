'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import {
  HeartPulse, Bell, Search, MessageCircle, LogOut, User, Moon, Sun,
  ChevronDown, ShieldAlert, WifiOff, LifeBuoy, Type,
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
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { ROLES } from '@/lib/constants';
import { DEFAULT_LANG, formatDateTime } from '@/lib/i18n'
import { TopToggles } from '@/components/app/common/top-toggles'
import { useLargeText } from '@/lib/offline/display-prefs'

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
  const [notifPromptOpen, setNotifPromptOpen] = React.useState(false)
  const [enabling, setEnabling] = React.useState(false)
  const [notifGranted, setNotifGranted] = React.useState(false)
  const largeText = useLargeText()

  // Hindi-first for the patient surface: until the user explicitly picks a
  // language in this picker, patients/family members get Hindi. (The store
  // still defaults to 'en' — worker A; see DEFAULT_LANG note in lib/i18n.ts.
  // An explicit choice is remembered in localStorage and always wins.)
  React.useEffect(() => {
    if (!session) return
    if (session.role !== ROLES.PATIENT && session.role !== ROLES.FAMILY_MEMBER) return
    try {
      if (!localStorage.getItem('swasth-lang-chosen') && lang !== DEFAULT_LANG) {
        setLang(DEFAULT_LANG)
      }
    } catch {
      // storage unavailable: leave language as-is
    }
  }, [session?.role])

  // <html lang/dir> sync lives in HtmlLangSync (registry-driven, RTL-aware).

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

  // Detect current notification permission state on mount
  React.useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifGranted(false)
      return
    }
    setNotifGranted(Notification.permission === 'granted')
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
      toast.success(t('topbar.allRead'))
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

  const logout = async () => {
    // Server logout FIRST (final-audit): clears the httpOnly auth +
    // refresh cookies and revokes the refresh family. Clearing only
    // local state left a valid session cookie on shared rural phones.
    // Client state is cleared regardless, even if the call fails.
    try {
      await api.post('/auth/logout', {})
    } catch {
      // Offline/server error: still drop local session below.
    } finally {
      setSession(null)
      toast.success(t('topbar.loggedOut'))
    }
  }

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next === 'dark')
    }
  }

  const enableNotifications = async () => {
    setEnabling(true)
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        toast.error(t('fcm.unsupported'))
        setNotifPromptOpen(false)
        return
      }
      const { FCM_VAPID_KEY, getFcmMessaging } = await import('@/lib/firebase')
      if (!FCM_VAPID_KEY) {
        toast.error('VAPID key not configured. Set NEXT_PUBLIC_FIREBASE_VAPID_KEY.')
        setNotifPromptOpen(false)
        return
      }
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') {
        toast.error(t('fcm.denied'))
        setNotifPromptOpen(false)
        return
      }
      setNotifGranted(true)
      // Get the token and register
      const messaging = await getFcmMessaging()
      if (!messaging) {
        toast.error(t('fcm.unsupported'))
        setNotifPromptOpen(false)
        return
      }
      const { getToken } = await import('firebase/messaging')
      let swReg: ServiceWorkerRegistration | null = null
      try {
        if ('serviceWorker' in navigator) {
          swReg = await navigator.serviceWorker.register(
            process.env.NODE_ENV === 'production' ? '/sw.js' : '/firebase-messaging-sw.js',
            { scope: '/' }
          )
        }
      } catch (e) {
        console.warn('[topbar] SW register failed:', e)
      }
      const token = await getToken(messaging, {
        vapidKey: FCM_VAPID_KEY,
        serviceWorkerRegistration: swReg || undefined,
      })
      if (!token) {
        toast.error('Could not get FCM token. Try again later.')
        setNotifPromptOpen(false)
        return
      }
      try {
        await api.post('/devices/register-token', { token })
        toast.success(t('fcm.granted'))
      } catch (e: any) {
        toast.error(e?.message || 'Could not register device')
      }
    } catch (e: any) {
      toast.error(e?.message || 'Failed to enable notifications')
    } finally {
      setEnabling(false)
      setNotifPromptOpen(false)
    }
  }

  return (
    <header className="sticky top-0 z-20 border-b border-border/60 bg-background">
      <div className="flex min-h-14 flex-wrap items-center gap-x-1.5 gap-y-1 px-3 py-1.5 sm:gap-3 sm:px-4 sm:py-1">
        {/* Mobile logo */}
        <div className="order-1 flex min-w-0 items-center gap-2 sm:order-none md:hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <HeartPulse className="h-4 w-4" />
          </div>
          <span className="truncate font-semibold">{t('app.name')}</span>
        </div>

        {/* Search bar (desktop) — only patients */}
        {session.role === ROLES.PATIENT && (
          <button
            onClick={() => setView('find-medicine')}
            className="hidden md:flex items-center gap-2 h-9 px-3 rounded-md border border-input bg-muted/40 hover:bg-muted text-sm text-muted-foreground w-72"
            aria-label="Search medicines"
          >
            <Search className="h-4 w-4" />
            <span>{t('common.search.placeholder')}</span>
          </button>
        )}

        <div className="order-2 min-w-0 flex-1 sm:order-none" />

        {/* Online status */}
        {!isOnline && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-warning bg-secondary border border-border rounded-md px-2 py-1">
            <WifiOff className="h-3.5 w-3.5" /> {t('common.offline')}
          </span>
        )}

        {/* Language toggle: ALWAYS visible at the top, one tap to the
            big-tile native-script picker with audio (13 languages). */}
        {/* Mobile row 2: language + voice + display toggles, full width so
            bell/profile stay on row 1 and nothing runs offscreen at 360px.
            sm:contents restores the single desktop row. */}
        <div className="order-5 flex w-full min-w-0 items-center gap-1.5 sm:contents">
        <TopToggles compact className="min-w-0 flex-1 sm:flex-none" />

        {/* Large-text toggle */}
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto min-h-11 min-w-11 shrink-0 sm:ml-0 sm:min-h-12 sm:min-w-12"
          onClick={largeText.toggle}
          aria-label={t('a11y.largeText')}
          aria-pressed={largeText.enabled}
          title={largeText.enabled ? t('a11y.largeTextOn') : t('a11y.largeText')}
        >
          <Type className={cn('h-5 w-5', largeText.enabled && 'text-primary')} />
        </Button>

        {/* Theme toggle */}
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0 sm:min-h-12 sm:min-w-12" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        {/* AI chat */}
        <Button variant="outline" size="sm" onClick={() => setChatOpen(true)} className="hidden min-h-12 md:inline-flex">
          <MessageCircle className="h-4 w-4 mr-1.5" />
          {t('chat.title')}
        </Button>
        </div>

        {/* Enable-notifications bell (shows a dot if permission not granted) */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative order-3 min-h-11 min-w-11 shrink-0 sm:order-none sm:min-h-12 sm:min-w-12"
              aria-label="Notifications"
              onClick={() => {
                if (!notifGranted) setNotifPromptOpen(true)
              }}
            >
              <Bell className="h-4.5 w-4.5" />
              {unread > 0 && (
                <span className="absolute top-1 right-1 inline-flex items-center justify-center text-[13px] rounded-full bg-destructive text-destructive-foreground h-4 min-w-4 px-1">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
              {!notifGranted && (
                <span
                  aria-label="Notifications not enabled"
                  title="Enable notifications"
                  className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#f2c14e] ring-2 ring-background"
                />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] p-0">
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
                        <div className="text-[13px] text-muted-foreground mt-1">
                          {formatDateTime(lang, n.createdAt)}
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
            <Button variant="ghost" size="sm" className="order-4 min-h-11 shrink-0 gap-1.5 pl-1.5 pr-1.5 sm:order-none sm:min-h-12 sm:gap-2 sm:pr-2">
              <Avatar className="h-7 w-7">
                <AvatarFallback className="bg-primary/10 text-primary text-xs">{initials}</AvatarFallback>
              </Avatar>
              <span className="hidden max-w-24 truncate text-sm sm:inline">{session.name.split(' ')[0]}</span>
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
            <DropdownMenuItem onClick={() => setView(session?.role === ROLES.PATIENT || session?.role === ROLES.FAMILY_MEMBER ? 'profile' : 'home')}>
              <User className="h-4 w-4 mr-2" /> Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setChatOpen(true)}>
              <MessageCircle className="h-4 w-4 mr-2" /> {t('chat.title')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setView(session?.role === ROLES.ADMIN || session?.role === ROLES.SUPER_ADMIN ? 'admin-support' : 'support')}>
              <LifeBuoy className="h-4 w-4 mr-2" /> {t('footer.support')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive">
              <LogOut className="h-4 w-4 mr-2" /> {t('common.logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Enable notifications dialog */}
      <Dialog open={notifPromptOpen} onOpenChange={setNotifPromptOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary" />
              {t('fcm.enable')}
            </DialogTitle>
            <DialogDescription>{t('fcm.enableDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" onClick={() => setNotifPromptOpen(false)} disabled={enabling}>
              {t('fcm.maybe')}
            </Button>
            <Button onClick={enableNotifications} disabled={enabling}>
              {enabling ? '…' : t('fcm.enableNow')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  )
}
