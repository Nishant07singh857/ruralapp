'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAppStore } from '@/store/app-store'
import { homePathForRole, parseRoute, safeNextPath } from '@/lib/routes'
import { RealtimeProvider } from '@/components/app/realtime-provider'
import { FcmProvider } from '@/components/app/notifications/fcm-provider'

import { Sidebar, MobileNav } from '@/components/app/layout/sidebar'
import { Topbar } from '@/components/app/layout/topbar'
import { ChatWidget } from '@/components/app/chat/chat-widget'
import dynamic from 'next/dynamic'

const PatientViews = dynamic(() => import('@/components/app/patient/views').then(m => m.PatientViews))
const PharmacyViews = dynamic(() => import('@/components/app/pharmacy/views').then(m => m.PharmacyViews))
const DoctorViews = dynamic(() => import('@/components/app/doctor/views').then(m => m.DoctorViews))
const AdminViews = dynamic(() => import('@/components/app/admin/views').then(m => m.AdminViews))
const LabViews = dynamic(() => import('@/components/app/lab/views').then(m => m.LabViews))
const DeliveryViews = dynamic(() => import('@/components/app/delivery/views').then(m => m.DeliveryViews))
const VoiceOperator = dynamic(() => import('@/components/app/common/voice-operator').then(m => m.VoiceOperator))
const LoginScreen = dynamic(() => import('@/components/app/login').then(m => m.LoginScreen))
const PharmacyRegisterScreen = dynamic(() => import('@/components/app/pharmacy-register').then(m => m.PharmacyRegisterScreen))
const RegisterRequestScreen = dynamic(() => import('@/components/app/register-request').then(m => m.RegisterRequestScreen))
const ForgotPasswordScreen = dynamic(() => import('@/components/app/auth/forgot-password').then(m => m.ForgotPasswordScreen))
const ResetPasswordScreen = dynamic(() => import('@/components/app/auth/reset-password').then(m => m.ResetPasswordScreen))
import { LegalDialog, LegalLink } from '@/components/app/common/legal'
import { ServiceWorkerRegister, OfflineBanner } from '@/components/app/common/offline-banner'
import { ErrorBoundary } from '@/components/app/common/error-pages'
import { useT } from '@/components/app/common/use-t'
import { HeartPulse, Phone, ShieldCheck, FileText, Lock, Truck, RotateCcw, Cookie, Eye, Scale, ShieldAlert } from 'lucide-react'
import { ROLES } from '@/lib/constants';
import { UniversalSwitcher } from '@/components/app/auth/universal-switcher'
import { ForcedPasswordGate } from '@/components/app/auth/forced-password-change'
import { ModeToggle, ProShortcuts } from '@/components/app/common/pro-mode'
import { LoadingState as DesignLoadingState } from '@/components/design/states'

export function AppShell() {
  return (
    <ErrorBoundary>
      {/* No language selector in chrome (owner rule 2026-12-16):
          default English; language lives in Profile/Settings only. */}
      <AppShellInner />
      {/* Voice operation on every screen/role (papa: jo bole vo khule).
          Self-hides when Voice Operation is OFF and on the patient
          home/voice screens where the giant hero mic lives. */}
      <VoiceOperator />
    </ErrorBoundary>
  )
}

function AppShellInner() {
  const t = useT()
  React.useEffect(() => { void import('../../../sentry.client.config').catch(() => {}) }, [])
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const legalPage = useAppStore((s) => s.legalPage)
  const authView = useAppStore((s) => s.authView)
  const pathname = usePathname() ?? '/'
  const router = useRouter()

  // Session/cart are memory-only (HIGH 25, no PHI in localStorage): after
  // a reload the session is restored from the httpOnly auth cookie.
  // Guard decisions wait for that restore so a signed-in deep link never
  // flashes /login or bounces through the guard.
  const [hydrated, setHydrated] = React.useState(false)
  React.useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!useAppStore.getState().session) {
        const { restoreSessionFromCookie } = await import('@/lib/client-session')
        await restoreSessionFromCookie()
      }
      if (!cancelled) setHydrated(true)
    })()
    return () => { cancelled = true }
  }, [])

  // Initialize theme from store on mount
  const theme = useAppStore((s) => s.theme)
  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }
  }, [theme])

  // URL is the source of truth: sync the store from the pathname on mount,
  // on in-app navigation (setView pushes the URL), and on back/forward
  // (Next updates usePathname for history entries it patched; the popstate
  // listener covers query-only traversals where pathname doesn't change).
  const syncFromUrl = React.useCallback(() => {
    if (typeof window === 'undefined') return
    const { pathname: path, search } = window.location
    const route = parseRoute(path, search)
    const store = useAppStore.getState()
    if (route.kind === 'app') {
      store.syncViewFromRoute(route.view, route.params)
    } else if (route.kind === 'auth') {
      store.syncAuthViewFromRoute(route.authView)
    }
  }, [])

  React.useEffect(() => {
    syncFromUrl()
  }, [pathname, syncFromUrl])

  React.useEffect(() => {
    window.addEventListener('popstate', syncFromUrl)
    return () => window.removeEventListener('popstate', syncFromUrl)
  }, [syncFromUrl])

  const route = parseRoute(pathname)

  // Auth guard + role guard. Runs only after hydration; renders a loading
  // screen (below) while a redirect is in flight instead of flashing the
  // wrong shell.
  React.useEffect(() => {
    if (!hydrated) return
    if (route.kind === 'app' || route.kind === 'unknown-protected') {
      if (!session) {
        const next = `${window.location.pathname}${window.location.search}`
        router.replace(`/login?next=${encodeURIComponent(next)}`)
      } else if (!route.roles.includes(session.role)) {
        router.replace(homePathForRole(session.role))
      } else if (route.kind === 'unknown-protected') {
        // Known shell, unknown section (typo/stale link): land on the
        // role home rather than a dead screen.
        router.replace(homePathForRole(session.role))
      }
    } else if (route.kind === 'auth' && session && route.authView !== 'forgot' && route.authView !== 'reset') {
      // Already signed in: /login etc. go to ?next= or the role home.
      const next = new URLSearchParams(window.location.search).get('next')
      router.replace(safeNextPath(next, session.role))
    }
    // route is derived from pathname; session/hydrated drive re-checks.
  }, [hydrated, session, pathname, router])

  const redirecting =
    !hydrated ||
    ((route.kind === 'app' || route.kind === 'unknown-protected') &&
      (!session || !route.roles.includes(session.role) || route.kind === 'unknown-protected')) ||
    (route.kind === 'auth' && !!session && route.authView !== 'forgot' && route.authView !== 'reset')

  if (redirecting) return <ShellLoading />

  // First-login forced password change (admin-created ID on a temporary
  // password): no dashboard until the user sets their own password.
  // Forgot/reset stay reachable — resetting also clears the flag.
  if (session && !(route.kind === 'auth' && (route.authView === 'forgot' || route.authView === 'reset'))) {
    if ((session as any).mustChangePassword) {
      return <ForcedPasswordGate>{null}</ForcedPasswordGate>
    }
  }

  // Auth views — when session is null, route by authView (synced from URL)
  if (!session) {
    if (authView === 'forgot') return <ForgotPasswordScreen />
    if (authView === 'reset') return <ResetPasswordScreen />
    if (authView === 'register') return <RegisterRequestScreen />
    if (authView === 'pharmacy-register' || view === 'pharmacy-register') return <PharmacyRegisterWithFooter legalPage={legalPage} />
    return <LoginScreen />
  }

  return (
    <RealtimeProvider>
      <ServiceWorkerRegister />
      <FcmProvider>
        <OfflineGate>
          <div className={`app-shell-root flex h-dvh flex-col overflow-hidden bg-background text-foreground ${session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER ? 'theme-aangan' : 'theme-work'}`}>
            {/* Emergency banner */}
            <EmergencyBanner />

            <div className="flex flex-1 min-h-0">
              <Sidebar />
              <div className="flex-1 flex flex-col min-w-0">
                <Topbar />
                <OfflineBanner />
                <main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin pb-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] outline-none min-[600px]:pb-10">
                  <div className="mx-auto max-w-6xl px-4 py-4 min-[600px]:py-6 min-[1200px]:max-w-7xl">
                    <div className={`mb-3 items-center justify-end gap-2 ${(session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) && view === 'home' ? 'hidden min-[600px]:flex' : 'flex'}`}>
                      <ModeToggle />
                    </div>
                    <ProShortcuts />
                    <UniversalSwitcher />
                    <React.Suspense fallback={<ViewSkeleton label={t('pubv2.loading')} />}>
                      <ViewRenderer />
                    </React.Suspense>
                  </div>
                  {/* Footer lives inside the scroll area (not pinned under
                      the fixed bottom nav); main's pb clears nav+safe-area
                      so every footer link scrolls fully into reach. */}
                  <Footer />
                </main>
              </div>
            </div>

            <MobileNav />
            <ChatWidget />
          </div>
        </OfflineGate>
        <LegalDialog page={legalPage} />
      </FcmProvider>
    </RealtimeProvider>
  )
}

/** Content-shaped skeleton while a lazy role view chunk loads. */
function ViewSkeleton({ label }: { label: string }) {
  return <DesignLoadingState label={label} rows={4} className="py-2" />
}

/** Shown while the persisted session rehydrates or a guard redirect runs. */
function ShellLoading() {
  const t = useT()
  return (
    <div
      className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-background text-foreground"
      role="status"
      aria-busy="true"
      aria-label={t('pubv2.loading')}
    >
      <div className="flex h-14 w-14 animate-pulse items-center justify-center rounded-full bg-sw-forest text-sw-lime motion-reduce:animate-none">
        <HeartPulse className="h-6 w-6" />
      </div>
      <p className="text-base text-muted-foreground">{t('pubv2.loading')}</p>
    </div>
  )
}

function PharmacyRegisterWithFooter({ legalPage }: { legalPage: any }) {
  return (
    <>
      <PharmacyRegisterScreen />
      <LegalDialog page={legalPage} />
    </>
  )
}

function ViewRenderer() {
  const session = useAppStore((s) => s.session)
  if (!session) return null
  if (session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) return <PatientViews />
  if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST || session.role === 'ASHA_WORKER') return <PharmacyViews />
  if (session.role === ROLES.DOCTOR) return <DoctorViews />
  if (session.role === ROLES.DELIVERY_PARTNER) return <DeliveryViews />
  if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN || session.role === 'SUPPORT_AGENT') return <AdminViews />
    if (session.role === ROLES.LAB_ADMIN || session.role === 'LAB_OPERATOR') return <LabViews />
  return null
}

// Show a full-screen offline page if the browser has been offline for >5s.
function OfflineGate({ children }: { children: React.ReactNode }) {
  const [showOffline, setShowOffline] = React.useState(false)
  const [offlineSince, setOfflineSince] = React.useState<number | null>(null)

  const offlineSinceRef = React.useRef<number | null>(offlineSince)
  React.useEffect(() => { offlineSinceRef.current = offlineSince }, [offlineSince])

  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const update = () => {
      if (!navigator.onLine) {
        setOfflineSince((prev) => prev ?? Date.now())
      } else {
        setOfflineSince(null)
        setShowOffline(false)
      }
    }
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // Tick only while offline — no idle 500ms interval on the happy path.
  React.useEffect(() => {
    if (offlineSince == null) return
    const interval = setInterval(() => {
      setShowOffline(Date.now() - offlineSince >= 5000)
    }, 500)
    return () => clearInterval(interval)
  }, [offlineSince])

  // 60d: offline is a banner + outbox queue, never a full-screen dead end.
  void showOffline
  return <>{children}</>
}

function EmergencyBanner() {
  const t = useT()
  return (
    <div className="emergency-banner flex items-center justify-center gap-2 bg-destructive px-3 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] text-center text-[0.8125rem] leading-snug text-white min-[600px]:px-4 min-[600px]:text-base">
      <ShieldCheck className="hidden h-3.5 w-3.5 shrink-0 min-[430px]:block" />
      <span className="font-medium">{t('emergency.banner')}</span>
    </div>
  )
}

function Footer() {
  const t = useT()
  return (
    <footer className="mt-6 border-t border-sw-hairline bg-sw-sage/60 px-4 py-4">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 min-[1200px]:max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-2 text-base text-sw-muted">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
              <HeartPulse className="h-3.5 w-3.5" />
            </div>
            <span className="font-semibold text-sw-forest">Swasth<span aria-hidden className="text-sw-forest">.</span></span>
            <span aria-hidden>·</span>
            <span>{t('footer.made')}</span>
          </div>
          <a href="tel:112" className="hover:underline flex items-center gap-1 text-destructive font-medium">
            <Phone className="h-3 w-3" /> 112
          </a>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 text-base text-sw-muted">
          <LegalLink page="privacy"><span className="inline-flex items-center gap-1 hover:text-foreground"><FileText className="h-3 w-3" /> {t('footer.privacy')}</span></LegalLink>
          <LegalLink page="terms"><span className="inline-flex items-center gap-1 hover:text-foreground"><FileText className="h-3 w-3" /> {t('footer.terms')}</span></LegalLink>
          <LegalLink page="refund"><span className="inline-flex items-center gap-1 hover:text-foreground"><RotateCcw className="h-3 w-3" /> {t('footer.refund')}</span></LegalLink>
          <LegalLink page="shipping"><span className="inline-flex items-center gap-1 hover:text-foreground"><Truck className="h-3 w-3" /> {t('footer.shipping')}</span></LegalLink>
          <LegalLink page="disclaimer"><span className="inline-flex items-center gap-1 hover:text-foreground"><Lock className="h-3 w-3" /> {t('footer.disclaimer')}</span></LegalLink>
          <LegalLink page="accessibility"><span className="inline-flex items-center gap-1 hover:text-foreground"><Eye className="h-3 w-3" /> {t('footer.accessibility')}</span></LegalLink>
          <LegalLink page="cookie"><span className="inline-flex items-center gap-1 hover:text-foreground"><Cookie className="h-3 w-3" /> {t('footer.cookie')}</span></LegalLink>
          <LegalLink page="acceptable-use"><span className="inline-flex items-center gap-1 hover:text-foreground"><Scale className="h-3 w-3" /> {t('footer.acceptableUse')}</span></LegalLink>
          <LegalLink page="security"><span className="inline-flex items-center gap-1 hover:text-foreground"><ShieldCheck className="h-3 w-3" /> {t('footer.security')}</span></LegalLink>
          <LegalLink page="responsible-disclosure"><span className="inline-flex items-center gap-1 hover:text-foreground"><ShieldAlert className="h-3 w-3" /> {t('footer.disclosure')}</span></LegalLink>
        </div>
      </div>
    </footer>
  )
}


