'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { performLogout } from '@/lib/client-session'
import {
  Bell, Search, MessageCircle, LogOut, User, Moon, Sun, Type,
  ChevronDown, ShieldAlert, WifiOff, LifeBuoy, LayoutDashboard, ShoppingBag, Package, Menu, X, Ellipsis,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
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
import { formatDateTime } from '@/lib/i18n'
import { Wordmark } from '@/components/design/wordmark'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { pharmacyGroups, groupLabel } from '@/components/app/layout/sidebar'
import { VoiceNavButton } from '@/components/app/common/voice-nav'
import { friendlyError } from '@/lib/friendly-error'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { useLargeText } from '@/lib/offline/display-prefs'

interface NotificationItem {
  id: string
  type: string
  title: string
  message: string
  read: boolean
  createdAt: string
  data?: string | null
}


export function Topbar() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const lang = useAppStore((s) => s.lang)
  const setChatOpen = useAppStore((s) => s.setChatOpen)
  const setView = useAppStore((s) => s.setView)
  const view = useAppStore((s) => s.view)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  const largeText = useLargeText()

  const [notifications, setNotifications] = React.useState<NotificationItem[]>([])
  const [unread, setUnread] = React.useState(0)
  const [isOnline, setIsOnline] = React.useState(true)
  const [notifPromptOpen, setNotifPromptOpen] = React.useState(false)
  const [enabling, setEnabling] = React.useState(false)
  const [notifGranted, setNotifGranted] = React.useState(false)
  const [notifStale, setNotifStale] = React.useState(false)
  const [notifOpen, setNotifOpen] = React.useState(false)
  const [notifLoaded, setNotifLoaded] = React.useState(false)
  const [loggingOut, setLoggingOut] = React.useState(false)
  const [drawerOpen, setDrawerOpen] = React.useState(false)

  // Language: explicit choice (selector pill / Profile) always wins;
  // with no choice stored the default is English (owner rule
  // 2026-12-24 — browser language never auto-switches).

  // <html lang/dir> sync lives in HtmlLangSync (registry-driven, RTL-aware).

  const refresh = React.useCallback(async () => {
    try {
      const res = await api.get<{ items: NotificationItem[]; unread: number }>('/notifications')
      setNotifications(res.items)
      setUnread(res.unread)
      setNotifStale(false)
      setNotifLoaded(true)
    } catch {
      // Poll fail: purani list rehti hai, par badge par stale sanket.
      setNotifStale(true)
    }
  }, [])

  React.useEffect(() => {
    refresh()
    // Idle: no 20s poll while the tab is hidden; catch up on return.
    const interval = setInterval(() => {
      if (!document.hidden) refresh()
    }, 20000)
    const onVisible = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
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

  const initials = session.name.trim().split(/\s+/).map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'S'
  // Pharmacy shell = Dribbble board toolbar language: pale canvas
  // header, white pill controls, pill search. Other panels unchanged.
  const isPharmacy = session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST

  const markAllRead = async () => {
    try {
      await api.patch('/notifications', {})
      await refresh()
      toast.success(t('topbar.allRead'))
    } catch (e: any) {
      toast.error(friendlyError(e))
    }
  }
  const markRead = async (n: NotificationItem) => {
    // Popover band karo navigate se pehle — khula reh jata tha (audit).
    setNotifOpen(false)
    try {
      await api.post(`/notifications/${n.id}/read`, {})
      refresh()
    } catch {}
    // Notification dabane par asal jagah khule (band gali nahi).
    let data: Record<string, string> = {}
    try { data = n.data ? JSON.parse(n.data) : {} } catch { data = {} }
    const type = `${n.type} ${data.type ?? ''}`.toUpperCase()
    const role = session.role
    if (type.includes('SUPPORT') || type.includes('TICKET')) {
      setView(role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN || role === 'SUPPORT_AGENT' ? 'admin-support' : 'support')
    } else if (type.includes('ORDER') || type.includes('DELIVERY') || data.orderId || data.id) {
      if (role === ROLES.DELIVERY_PARTNER && (data.orderId || data.id)) setView('del-order-detail', { id: data.orderId || data.id })
      else if (role === ROLES.PHARMACY_ADMIN || role === ROLES.PHARMACIST) setView('ph-orders')
      else if (role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN || role === 'SUPPORT_AGENT') setView('admin-orders')
      else if (role === ROLES.LAB_ADMIN || role === 'LAB_OPERATOR') setView('lab-orders')
      else setView('orders')
    } else if (type.includes('PRESCRIPTION')) setView('prescriptions')
    else if (type.includes('APPOINTMENT')) setView(role === ROLES.DOCTOR ? 'doc-appointments' : 'appointments')
    else if (type.includes('REFERRAL')) setView(role === 'ASHA_WORKER' ? 'asha-referrals' : 'referrals')
    else {
      // Unknown type: chup-chaap mark-read nahi — user ko batao kya tha.
      toast(n.title, { description: n.message })
    }
  }

  const logout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    // HIGH 25: unregister FCM, end server session (cookies + refresh
    // family), clear query cache/cart/per-user storage/SW caches.
    // Local state is cleared regardless, even if the network fails.
    try {
      await performLogout()
      toast.success(t('topbar.loggedOut'))
    } finally {
      setLoggingOut(false)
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
        toast.error(t('fcm.unsupported'))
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
      const { getToken } = await import('@firebase/messaging')
      let swReg: ServiceWorkerRegistration | null = null
      try {
        if ('serviceWorker' in navigator) {
          swReg = await navigator.serviceWorker.register(
            '/sw.js',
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
        toast.error(t('common.error'))
        setNotifPromptOpen(false)
        return
      }
      try {
        await api.post('/devices/register-token', { token })
        toast.success(t('fcm.granted'))
      } catch (e: any) {
        toast.error(friendlyError(e, t('common.error')))
      }
    } catch (e: any) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      setEnabling(false)
      setNotifPromptOpen(false)
    }
  }

  return (
    <header className={cn(
      'sticky top-0 z-20 shrink-0 pt-[env(safe-area-inset-top)]',
      isPharmacy
        ? 'bg-[#f6f2e9]/95 min-[600px]:bg-[#e9ede5]/95 dark:bg-[#07211c]/95 min-[600px]:dark:bg-[#07211c]/95'
        : 'sw-topbar',
    )}>
      <div className={cn(
        'flex flex-nowrap items-center gap-x-2 gap-y-1',
        isPharmacy
          ? 'px-4 py-2 min-[600px]:px-5 min-[600px]:py-2.5'
          : 'min-h-[3.25rem] px-2 py-1.5 min-[400px]:px-2.5 min-[600px]:flex-wrap min-[600px]:gap-3 min-[600px]:px-4 min-[600px]:py-1',
      )}>
        {/* Pharmacy mobile: hamburger opens side drawer with the
            remaining sections (bottom nav = main sections only). */}
        {isPharmacy && (
          <button
            type="button"
            aria-label={t('nav.allFeatures')}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className="order-1 flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.08)] outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 min-[600px]:hidden dark:bg-white/10 dark:text-sw-cream dark:shadow-none"
          >
            <Menu className="size-5" aria-hidden />
          </button>
        )}
        {/* Mobile logo */}
        <div className="order-1 flex shrink-0 items-center min-[600px]:order-none min-[600px]:hidden">
          <Wordmark label={t('app.name')} size="sm" className="text-[1rem] min-[360px]:text-[1.125rem] min-[400px]:text-[1.3125rem]" />
        </div>

        {/* Pharmacy view tabs (reference toolbar row 1): small
            icon+13px tabs, active = white pill. Inventory tab keeps
            the old search-pill destination reachable. */}
        {isPharmacy && (
          <nav aria-label={t('nav.allFeatures')} className="order-1 hidden items-center gap-1 min-[600px]:order-none min-[600px]:flex">
            {([
              { key: 'ph-dashboard', label: t('nav.home'), icon: LayoutDashboard },
              { key: 'ph-orders', label: t('nav.orders'), icon: ShoppingBag },
              { key: 'ph-requests', label: t('phdash.requests'), icon: Bell },
              { key: 'ph-inventory', label: t('phdash.inventory'), icon: Package },
            ] as const).map((tab) => {
              const Icon = tab.icon
              const active = view === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  title={tab.label}
                  aria-label={tab.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setView(tab.key)}
                  className={cn(
                    'flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] leading-none outline-none transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60',
                    active
                      ? 'bg-white font-semibold text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.10)] dark:bg-white/10 dark:text-sw-cream dark:shadow-none'
                      : 'font-medium text-sw-ink/65 hover:bg-white/70 hover:text-sw-ink dark:text-sw-cream/65 dark:hover:bg-white/5 dark:hover:text-white',
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="hidden whitespace-nowrap min-[1100px]:inline">{tab.label}</span>
                </button>
              )
            })}
          </nav>
        )}

        {/* Search bar (desktop) — only patients */}
        {(session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) && (
          <button
            onClick={() => setView('find-medicine')}
            className="sw-press sw-hover-lift group hidden min-h-12 w-44 items-center gap-2.5 rounded-2xl border border-input bg-sw-card py-1.5 pe-4 ps-1.5 text-base text-sw-muted outline-none hover:border-sw-olive/40 hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-[600px]:flex min-[840px]:w-72"
            aria-label={t('pubv2.searchMedicines')}
          >
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest transition-transform duration-200 group-hover:scale-105">
              <Search className="h-4 w-4" />
            </span>
            <span className="truncate">{t('common.search.placeholder')}</span>
          </button>
        )}

        <div className="order-2 min-w-0 flex-[1_1_0%] min-[600px]:order-none" />

        {/* Online status */}
        {!isOnline && (
          <span role="status" className="inline-flex min-w-0 shrink items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-sage px-2.5 py-1.5 text-sm font-semibold leading-tight text-sw-forest">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-destructive" />
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden /> <span className="truncate">{t('common.offline')}</span>
          </span>
        )}

        {/* AI chat */}
        {isPharmacy ? (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="order-3 hidden h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-medium leading-none text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.08)] outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 min-[600px]:order-none min-[1100px]:flex dark:bg-white/10 dark:text-sw-cream dark:shadow-none dark:hover:bg-white/15"
          >
            <MessageCircle className="size-4" aria-hidden />
            {t('chat.title')}
          </button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setChatOpen(true)} className="sw-press hidden rounded-full border-input bg-sw-card hover:bg-sw-mint min-[840px]:inline-flex">
            <MessageCircle className="h-4 w-4 mr-1.5" />
            {t('chat.title')}
          </Button>
        )}

        {/* Voice navigation (patient/family only): say a page name or a
            medicine to search and it opens at once; "bolkar order" /
            "<dawai> chahiye" still reach the voice-order flow. Other
            roles' panels get no voice-nav mic (patient section only). */}
        {(session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) && (
          <VoiceNavButton surface="patient" showLabel className="order-3 min-[600px]:order-none" />
        )}

        {/* Language selector: work roles (pharmacy/doctor/lab/
            delivery/admin/ASHA) keep it on phones too (re-audit 2B —
            they have no Profile language tile and no voice mic, so
            the compact pill fits); patient/family phones stay ≥600px
            (logo/mic/theme/bell/avatar already fill the row, and
            Profile carries the full selector). */}
        {session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER ? (
          <LanguageMenu className="order-4 hidden min-[600px]:order-none min-[600px]:block" />
        ) : isPharmacy ? (
          // REAUDIT-2: the compact pill truncated to "Engl…" on phones.
          // Pharmacy keeps the full native name at every width; room is
          // made by moving the theme toggle into the user menu below
          // 600px (still one tap away, never removed).
          <LanguageMenu compact className="order-4 shrink-0 min-[600px]:order-none [&_button]:h-9 [&_button]:border-0 [&_button]:bg-white [&_button]:px-3 [&_button]:text-[13px] [&_button]:shadow-[0_1px_3px_rgb(11_59_54/0.08)] [&_button>span]:max-w-none dark:[&_button]:bg-white/10 dark:[&_button]:shadow-none" />
        ) : (
          <LanguageMenu compact className="order-4 min-[600px]:order-none" />
        )}

        {/* Night mode — top header, proper jagah: voice ke baad, bell se pehle */}
        <button
          type="button"
          aria-pressed={dark}
          aria-label={dark ? t('theme.day') : t('theme.night')}
          title={dark ? t('theme.day') : t('theme.night')}
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          className={cn(
            'sw-press order-4 shrink-0 items-center justify-center rounded-full text-sw-ink outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-[600px]:order-none',
            isPharmacy
              ? 'hidden size-9 bg-white shadow-[0_1px_3px_rgb(11_59_54/0.08)] hover:bg-sw-mint min-[600px]:flex dark:bg-white/10 dark:text-sw-cream dark:shadow-none dark:hover:bg-white/15'
              : 'flex h-[48px] w-[48px] border border-input bg-sw-card hover:bg-sw-sage min-[600px]:flex min-[600px]:h-12 min-[600px]:w-12',
          )}
        >
          {dark ? <Sun className={isPharmacy ? 'size-4' : 'h-5 w-5'} aria-hidden /> : <Moon className={isPharmacy ? 'size-4' : 'h-5 w-5'} aria-hidden />}
          <span className="sr-only">{dark ? t('theme.day') : t('theme.night')}</span>
        </button>

        {/* Enable-notifications bell (shows a dot if permission not granted) */}
        <Popover open={notifOpen} onOpenChange={setNotifOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn('sw-press relative order-5 shrink-0 rounded-full min-[600px]:order-none', isPharmacy ? 'size-9 bg-white shadow-[0_1px_3px_rgb(11_59_54/0.08)] hover:bg-sw-mint dark:bg-white/10 dark:shadow-none dark:hover:bg-white/15' : 'h-[48px] w-[48px] border border-input bg-sw-card hover:bg-sw-sage min-[600px]:h-12 min-[600px]:w-12')}
              aria-label={`${t('pubv2.notifications')}${unread > 0 ? ` (${unread})` : ''}${notifStale ? ' !' : ''}`}
            >
              <Bell className={isPharmacy ? 'size-4' : 'h-5 w-5'} aria-hidden />
              {unread > 0 && (
                <span key={unread} className="sw-pop sw-tabular absolute -top-1 -end-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-lime px-1 text-sm font-bold leading-none text-sw-forest ring-2 ring-sw-cream">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
              {!notifGranted && unread === 0 && (
                <span
                  aria-hidden
                  className="absolute top-1.5 end-1.5 h-2.5 w-2.5 rounded-full bg-sw-olive ring-2 ring-sw-cream"
                />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-sheet border-sw-hairline bg-sw-card p-0 text-sw-ink shadow-float">
            <div className="flex items-center justify-between border-b border-sw-hairline bg-sw-sage/60 px-4 py-2">
              <div className="text-base font-semibold tracking-tight">{t('notif.title')}</div>
              {unread > 0 && (
                <button onClick={markAllRead} className="min-h-12 rounded-full px-2 text-sm font-semibold text-sw-olive outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                  {t('notif.markAllRead')}
                </button>
              )}
            </div>
            {!notifGranted ? (
              <button type="button" onClick={() => { setNotifOpen(false); setNotifPromptOpen(true) }} className="flex min-h-12 w-full items-center gap-2 border-b border-sw-hairline bg-sw-mint px-4 text-start text-base font-bold text-sw-forest">
                <Bell className={isPharmacy ? 'size-4' : 'h-5 w-5'} aria-hidden /> {t('fcm.enable')}
              </button>
            ) : null}
            <ScrollArea className="h-80 max-h-[calc(100dvh-10rem)]">
              {notifications.length === 0 && notifStale && !notifLoaded ? (
                <div className="space-y-3 p-4 text-center">
                  <p className="text-base text-sw-muted" role="alert">{t('common.error')}</p>
                  <button type="button" onClick={() => void refresh()} className="min-h-12 rounded-full border border-input bg-sw-card px-5 text-base font-bold text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                    {t('common.retry')}
                  </button>
                </div>
              ) : notifications.length === 0 ? (
                <div className="p-4 text-center text-base text-sw-muted">{t('notif.empty')}</div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => void markRead(n)}
                    className={cn(
                      'sw-press min-h-12 w-full border-b border-sw-hairline px-3.5 py-3 text-start outline-none last:border-b-0 hover:bg-sw-sage focus-visible:bg-sw-sage',
                      !n.read && 'bg-sw-mint'
                    )}
                  >
                    <div className="flex items-start gap-2">
                      {!n.read && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-sw-forest" aria-hidden />}
                      <div className="flex-1 min-w-0">
                        <div className="truncate text-base font-medium">{n.title}</div>
                        <div className="line-clamp-2 text-base text-sw-muted">{n.message}</div>
                        <div className="mt-1 text-sm text-sw-muted">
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
            <Button variant="ghost" size="sm" aria-label={`${session.name} — ${t('common.profile')}`} className={cn('sw-press order-6 shrink-0 justify-center rounded-full px-0 py-0 min-[600px]:order-none', isPharmacy ? 'size-9 gap-1.5 bg-white shadow-[0_1px_3px_rgb(11_59_54/0.08)] hover:bg-sw-mint min-[840px]:h-9 min-[840px]:w-auto min-[840px]:ps-1 min-[840px]:pe-2.5 dark:bg-white/10 dark:shadow-none dark:hover:bg-white/15' : 'h-[48px] w-[48px] gap-2 border border-input bg-sw-card hover:bg-sw-sage min-[600px]:h-12 min-[600px]:w-auto min-[600px]:py-1.5 min-[600px]:ps-1.5 min-[600px]:pe-2.5')}>
              <Avatar className={isPharmacy ? 'size-7' : 'h-9 w-9 ring-2 ring-sw-mint'}>
                <AvatarFallback className={cn('bg-sw-forest font-bold text-sw-lime', isPharmacy ? 'text-[11px]' : 'text-sm')}>{initials}</AvatarFallback>
              </Avatar>
              <span className={cn('hidden max-w-24 truncate font-semibold min-[840px]:inline', isPharmacy ? 'text-[13px]' : 'text-sm')}>{session.name.replace(/^Dr\.?\s+/i, '').split(' ')[0]}</span>
              <ChevronDown className="hidden h-4 w-4 text-sw-muted min-[600px]:block" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 rounded-sheet border-sw-hairline bg-sw-card p-1.5 text-sw-ink shadow-float">
            <DropdownMenuLabel className="text-sm">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate">{session.name}</span>
                <span className="truncate text-sm font-normal text-sw-muted">{session.email}</span>
                <Badge variant="outline" className="w-fit text-sm mt-1 capitalize">
                  {t(`role.${session.role}`)}
                </Badge>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="min-h-12" onClick={() => setView(
              session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER ? 'profile'
              : session.role === 'ASHA_WORKER' ? 'asha-home'
              : session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST ? 'ph-dashboard'
              : session.role === ROLES.DOCTOR ? 'doc-dashboard'
              : session.role === ROLES.DELIVERY_PARTNER ? 'del-dashboard'
              : session.role === ROLES.LAB_ADMIN || session.role === 'LAB_OPERATOR' ? 'lab-dashboard'
              : 'admin-dashboard')}>
              <User className="h-4 w-4 mr-2" aria-hidden /> {t('common.profile')}
            </DropdownMenuItem>
            {/* Large text reachable in every panel shell (audit A-01),
                not only patient mobile More. */}
            <DropdownMenuCheckboxItem
              checked={largeText.enabled}
              onCheckedChange={() => largeText.toggle()}
              onSelect={(e) => e.preventDefault()}
              className="min-h-12"
            >
              <Type className="h-4 w-4 mr-2" aria-hidden /> {t('a11y.largeText')}
            </DropdownMenuCheckboxItem>
            {isPharmacy && (
              <DropdownMenuItem className="min-h-12" onClick={() => setTheme(dark ? 'light' : 'dark')}>
                {dark ? <Sun className="h-4 w-4 mr-2" aria-hidden /> : <Moon className="h-4 w-4 mr-2" aria-hidden />}
                {dark ? t('theme.day') : t('theme.night')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="min-h-12" onClick={() => setChatOpen(true)}>
              <MessageCircle className="h-4 w-4 mr-2" aria-hidden /> {t('chat.title')}
            </DropdownMenuItem>
            {/* Support screen exists for patient + admin only; work
                panels have no support view (it bounced off the guard). */}
            {(session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER
              || session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN
              || session.role === 'SUPPORT_AGENT') && (
              <DropdownMenuItem className="min-h-12" onClick={() => setView(session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER ? 'support' : 'admin-support')}>
                <LifeBuoy className="h-4 w-4 mr-2" aria-hidden /> {t('footer.support')}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} disabled={loggingOut} aria-busy={loggingOut || undefined} className="min-h-12 text-destructive focus:text-destructive">
              <LogOut className="h-4 w-4 mr-2" aria-hidden /> {t('common.logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>


      {/* Pharmacy side drawer: remaining sections, ivory, store
          header, icon+label rows, active filled emerald. */}
      {isPharmacy && (
        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetContent
            side="left"
            className="flex w-[280px] max-w-[85vw] flex-col overflow-y-auto border-sw-hairline bg-[#f6f2e9] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] [&>button.pressable]:hidden dark:border-[#1d453c] dark:bg-[#0a2620]"
          >
            <SheetHeader className="pb-1 text-start">
              <div className="flex items-center gap-2.5">
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-[#0b3b36] text-[16px] font-bold text-sw-lime">
                  {t('app.name').trim().charAt(0) || 'S'}
                </span>
                <span className="min-w-0 flex-1">
                  <SheetTitle className="truncate text-[16px] font-semibold leading-tight text-sw-ink dark:text-sw-cream">
                    {session.name}
                  </SheetTitle>
                  <SheetDescription className="truncate text-[12px] capitalize leading-tight text-sw-muted">
                    {t(`role.${session.role}`)}
                  </SheetDescription>
                </span>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={() => setDrawerOpen(false)}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.08)] outline-none hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/10 dark:text-sw-cream dark:shadow-none"
                >
                  <X className="size-5" aria-hidden />
                </button>
              </div>
            </SheetHeader>
            <nav aria-label={t('nav.allFeatures')} className="px-3 pb-4">
              {pharmacyGroups(t).map((group, groupIndex) => {
                // Drawer = SAB kuch: Home samet har feature (owner
                // 2026-12-25), bottom-nav wale bhi — kuch missing nahi.
                const rest = group.items
                if (rest.length === 0) return null
                const heading = groupLabel(t, group)
                return (
                  <section key={group.headingKey ?? `drawer-${groupIndex}`} aria-label={heading}>
                    {heading ? (
                      <h3 className="px-2 pb-1 pt-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-sw-muted">
                        {heading}
                      </h3>
                    ) : null}
                    {rest.map((item) => {
                      const Icon = item.icon
                      const active = view === item.key
                      return (
                        <button
                          key={item.key}
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => { setDrawerOpen(false); setView(item.key) }}
                          className={cn(
                            'flex min-h-12 w-full items-center gap-3 rounded-[14px] px-3 text-start text-[14px] leading-tight outline-none transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 [&_svg]:[stroke-width:1.5]',
                            active
                              ? 'bg-[#0b3b36] font-semibold text-white dark:bg-sw-lime dark:text-sw-forest'
                              : 'font-medium text-sw-ink hover:bg-white dark:text-sw-cream dark:hover:bg-white/10',
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'flex size-9 shrink-0 items-center justify-center rounded-[10px]',
                              active ? 'bg-white/15 text-white dark:bg-sw-forest/15 dark:text-sw-forest' : 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime',
                            )}
                          >
                            <Icon className="size-[18px]" />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          <Ellipsis aria-hidden className={cn('size-4 shrink-0', active ? 'text-white/70' : 'text-sw-muted/60')} />
                        </button>
                      )
                    })}
                  </section>
                )
              })}
            </nav>
          </SheetContent>
        </Sheet>
      )}

      {/* Enable notifications dialog */}
      <Dialog open={notifPromptOpen} onOpenChange={setNotifPromptOpen}>
        <DialogContent showCloseButton={false} className="rounded-sheet border-sw-hairline bg-sw-cream text-sw-ink sm:max-w-md">
          <LocalizedDialogClose />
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
