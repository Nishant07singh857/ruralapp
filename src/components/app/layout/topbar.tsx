'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { performLogout } from '@/lib/client-session'
import {
  Bell, Search, MessageCircle, LogOut, User, Moon, Sun,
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
import { Wordmark } from '@/components/design/wordmark'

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
    // HIGH 25: unregister FCM, end server session (cookies + refresh
    // family), clear query cache/cart/per-user storage/SW caches.
    // Local state is cleared regardless, even if the network fails.
    await performLogout()
    toast.success(t('topbar.loggedOut'))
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
    <header className="sticky top-0 z-20 border-b border-sw-hairline bg-sw-cream/90 pt-safe backdrop-blur-md">
      <div className="flex min-h-14 flex-wrap items-center gap-x-1.5 gap-y-1 px-3 py-1.5 min-[600px]:gap-3 min-[600px]:px-4 min-[600px]:py-1">
        {/* Mobile logo */}
        <div className="order-1 flex min-w-0 items-center min-[600px]:order-none min-[600px]:hidden">
          <Wordmark label={t('app.name')} size="md" className="truncate" />
        </div>

        {/* Search bar (desktop) — only patients */}
        {session.role === ROLES.PATIENT && (
          <button
            onClick={() => setView('find-medicine')}
            className="hidden min-h-12 w-44 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 text-base text-sw-muted outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-[600px]:flex min-[840px]:w-72 min-[840px]:px-5"
            aria-label={t('pubv2.searchMedicines')}
          >
            <Search className="h-4 w-4" />
            <span className="truncate">{t('common.search.placeholder')}</span>
          </button>
        )}

        <div className="order-2 min-w-0 flex-1 min-[600px]:order-none" />

        {/* Online status */}
        {!isOnline && (
          <span className="hidden items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-sage px-3.5 py-1.5 text-sm font-semibold text-sw-forest min-[840px]:inline-flex">
            <WifiOff className="h-3.5 w-3.5" /> {t('common.offline')}
          </span>
        )}

        {/* Language toggle: ALWAYS visible at the top, one tap to the
            big-tile native-script picker with audio (13 languages). */}
        {/* Mobile row 2: language + voice + display toggles, full width so
            bell/profile stay on row 1 and nothing runs offscreen at 360px.
            sm:contents restores the single desktop row. */}
        <div className="order-5 flex w-full min-w-0 items-center gap-1.5 min-[600px]:contents">
        <TopToggles compact className="min-w-0 flex-1 min-[600px]:flex-none" />

        {/* Large-text toggle */}
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto min-h-12 min-w-12 shrink-0 rounded-full min-[600px]:ml-0"
          onClick={largeText.toggle}
          aria-label={t('a11y.largeText')}
          aria-pressed={largeText.enabled}
          title={largeText.enabled ? t('a11y.largeTextOn') : t('a11y.largeText')}
        >
          <Type className={cn('h-5 w-5', largeText.enabled && 'text-sw-olive')} />
        </Button>

        {/* Theme toggle */}
        <Button variant="ghost" size="icon" className="min-h-12 min-w-12 shrink-0 rounded-full" onClick={toggleTheme} aria-label={t('pubv2.toggleTheme')}>
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        {/* AI chat */}
        <Button variant="outline" size="sm" onClick={() => setChatOpen(true)} className="hidden rounded-full min-[840px]:inline-flex">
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
              className="relative order-3 min-h-12 min-w-12 shrink-0 rounded-full min-[600px]:order-none"
              aria-label={t('pubv2.notifications')}
              onClick={() => {
                if (!notifGranted) setNotifPromptOpen(true)
              }}
            >
              <Bell className="h-4.5 w-4.5" />
              {unread > 0 && (
                <span className="absolute top-1 end-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-lime px-1 text-[13px] font-semibold text-sw-forest">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
              {!notifGranted && (
                <span
                  aria-label="Notifications not enabled"
                  title="Enable notifications"
                  className="absolute -top-0.5 -end-0.5 h-2.5 w-2.5 rounded-full bg-sw-olive ring-2 ring-sw-cream"
                />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] rounded-[20px] border-sw-hairline bg-sw-card p-0 text-sw-ink">
            <div className="flex items-center justify-between px-3 py-2 border-b">
              <div className="text-base font-medium tracking-tight">{t('notif.title')}</div>
              {unread > 0 && (
                <button onClick={markAllRead} className="min-h-12 rounded-full px-2 text-sm font-semibold text-sw-olive outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                  {t('notif.markAllRead')}
                </button>
              )}
            </div>
            <ScrollArea className="h-80">
              {notifications.length === 0 ? (
                <div className="p-4 text-center text-base text-sw-muted">{t('notif.empty')}</div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => markRead(n.id)}
                    className={cn(
                      'min-h-12 w-full border-b border-sw-hairline px-3 py-2.5 text-start outline-none transition-colors last:border-b-0 hover:bg-sw-sage focus-visible:bg-sw-sage',
                      !n.read && 'bg-sw-mint'
                    )}
                  >
                    <div className="flex items-start gap-2">
                      {!n.read && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-sw-forest" aria-hidden />}
                      <div className="flex-1 min-w-0">
                        <div className="truncate text-base font-medium">{n.title}</div>
                        <div className="line-clamp-2 text-base text-sw-muted">{n.message}</div>
                        <div className="mt-1 text-[13px] text-sw-muted">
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
            <Button variant="ghost" size="sm" className="order-4 shrink-0 gap-1.5 rounded-full ps-1.5 pe-2 min-[600px]:order-none">
              <Avatar className="h-9 w-9">
                <AvatarFallback className="bg-sw-lime text-sm font-semibold text-sw-forest">{initials}</AvatarFallback>
              </Avatar>
              <span className="hidden max-w-24 truncate text-sm min-[840px]:inline">{session.name.split(' ')[0]}</span>
              <ChevronDown className="h-4 w-4 text-sw-muted" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 rounded-[20px] border-sw-hairline bg-sw-card text-sw-ink">
            <DropdownMenuLabel className="text-sm">
              <div className="flex flex-col gap-0.5">
                <span>{session.name}</span>
                <span className="text-sm font-normal text-sw-muted">{session.email}</span>
                <Badge variant="outline" className="w-fit text-xs mt-1 capitalize">
                  {t(`role.${session.role}`)}
                </Badge>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setView(session?.role === ROLES.PATIENT || session?.role === ROLES.FAMILY_MEMBER ? 'profile' : 'home')}>
              <User className="h-4 w-4 mr-2" /> {t('common.profile')}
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
        <DialogContent className="rounded-[28px] border-sw-hairline bg-sw-cream text-sw-ink sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-sw-olive" />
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
