'use client'

// CSS comes from segment layouts: auth.css on auth routes,
// globals.css on signed-in routes (Lighthouse LCP).

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAppStore } from '@/store/app-store'
import { homePathForRole, parseRoute, safeNextPath } from '@/lib/routes'
import { loadFullEnglish } from '@/lib/i18n'
import dynamic from 'next/dynamic'

// Signed-in chrome/providers are client-only lazy chunks (ssr:false):
// they never render on auth screens, and SSR of the signed-in shell is
// the loading state anyway. Statically importing them put sidebar +
// topbar + chat + realtime + FCM in /login's first-load JS (Lighthouse
// LCP). Auth screens keep SSR (default) so /login paints real content
// from HTML instead of waiting for hydration.
// react-query only serves signed-in views; lazy so /login first load
// does not pay for it.
const QueryProvider = dynamic(() => import('@/components/app/query-provider').then(m => m.QueryProvider), { ssr: false })
const RealtimeProvider = dynamic(() => import('@/components/app/realtime-provider').then(m => m.RealtimeProvider), { ssr: false })
const FcmProvider = dynamic(() => import('@/components/app/notifications/fcm-provider').then(m => m.FcmProvider), { ssr: false })
const Sidebar = dynamic(() => import('@/components/app/layout/sidebar').then(m => m.Sidebar), {
  ssr: false,
  // Same box as the real rail so the signed-in shell does not shift
  // while the chunk lands.
  loading: () => <aside aria-hidden className="sw-rail hidden min-h-0 w-24 shrink-0 flex-col min-[600px]:flex min-[840px]:w-52 min-[1200px]:w-60" />,
})
const MobileNav = dynamic(() => import('@/components/app/layout/sidebar').then(m => m.MobileNav), { ssr: false })
const Topbar = dynamic(() => import('@/components/app/layout/topbar').then(m => m.Topbar), {
  ssr: false,
  loading: () => (
    <header aria-hidden className="sw-topbar sticky top-0 z-20 shrink-0 pt-[env(safe-area-inset-top)]">
      <div className="flex min-h-[3.25rem] items-center px-2 py-1.5 min-[600px]:px-4 min-[600px]:py-1" />
    </header>
  ),
})
const ChatWidget = dynamic(() => import('@/components/app/chat/chat-widget').then(m => m.ChatWidget), { ssr: false })
const UniversalSwitcher = dynamic(() => import('@/components/app/auth/universal-switcher').then(m => m.UniversalSwitcher), { ssr: false })
const ForcedPasswordGate = dynamic(() => import('@/components/app/auth/forced-password-change').then(m => m.ForcedPasswordGate), { ssr: false })
const KeyboardShortcuts = dynamic(() => import('@/components/app/common/list-tools').then(m => m.KeyboardShortcuts), { ssr: false })
const LegalDialog = dynamic(() => import('@/components/app/common/legal').then(m => m.LegalDialog), { ssr: false })
const LegalLink = dynamic(() => import('@/components/app/common/legal').then(m => m.LegalLink), { ssr: false })
const ServiceWorkerRegister = dynamic(() => import('@/components/app/common/offline-banner').then(m => m.ServiceWorkerRegister), { ssr: false })
const OfflineBanner = dynamic(() => import('@/components/app/common/offline-banner').then(m => m.OfflineBanner), { ssr: false })

const PatientViews = dynamic(() => import('@/components/app/patient/views').then(m => m.PatientViews), { ssr: false })
const PharmacyViews = dynamic(() => import('@/components/app/pharmacy/views').then(m => m.PharmacyViews), { ssr: false })
const DoctorViews = dynamic(() => import('@/components/app/doctor/views').then(m => m.DoctorViews), { ssr: false })
const AdminViews = dynamic(() => import('@/components/app/admin/views').then(m => m.AdminViews), { ssr: false })
const LabViews = dynamic(() => import('@/components/app/lab/views').then(m => m.LabViews), { ssr: false })
const DeliveryViews = dynamic(() => import('@/components/app/delivery/views').then(m => m.DeliveryViews), { ssr: false })
const AshaViews = dynamic(() => import('@/components/app/asha/views').then(m => m.AshaViews), { ssr: false })
const VoiceOperator = dynamic(() => import('@/components/app/common/voice-operator').then(m => m.VoiceOperator), { ssr: false })
const PanelSettings = dynamic(() => import('@/components/app/layout/panel-settings').then(m => m.PanelSettings), { ssr: false })
import { useAshaPanelEnabled } from '@/components/app/common/panel-config'
import { performLogout } from '@/lib/client-session'
// pharmacy.css loads with each panel's lazy views chunk, not on
// auth screens (login CSS budget, senior-tester fix).
const LoginScreen = dynamic(() => import('@/components/app/login').then(m => m.LoginScreen))
const PharmacyRegisterScreen = dynamic(() => import('@/components/app/pharmacy-register').then(m => m.PharmacyRegisterScreen))
const RegisterRequestScreen = dynamic(() => import('@/components/app/register-request').then(m => m.RegisterRequestScreen))
const PatientRegisterScreen = dynamic(() => import('@/components/app/patient-register').then(m => m.PatientRegisterScreen))
const ForgotPasswordScreen = dynamic(() => import('@/components/app/auth/forgot-password').then(m => m.ForgotPasswordScreen))
const ResetPasswordScreen = dynamic(() => import('@/components/app/auth/reset-password').then(m => m.ResetPasswordScreen))
import { ErrorBoundary } from '@/components/app/common/error-pages'
import { InitialLangProvider, useT } from '@/components/app/common/use-t'
import type { Lang } from '@/store/app-store'
import { HeartPulse, ShieldCheck, FileText, Lock, Truck, RotateCcw, Cookie, Eye, Scale, ShieldAlert } from 'lucide-react'
import { ROLES } from '@/lib/constants';
import { LoadingState as DesignLoadingState } from '@/components/design/states'

export interface AppShellInitial {
  hasSessionCookie?: boolean
  /** Explicit language choice from the swasth-lang cookie (server). */
  initialLang?: Lang
  initialDict?: Record<string, string>
  /** Google client id when configured, null when not, undefined = unknown. */
  googleClientId?: string | null
  /** Explicit ?role= on /partner-apply, resolved server-side. */
  partnerRole?: string | null
}

export function AppShell(props: AppShellInitial) {
  const { initialLang = 'en', initialDict } = props
  return (
    <ErrorBoundary>
      <InitialLangProvider lang={initialLang} dict={initialDict}>
        <AppShellInner {...props} hasSessionCookie={props.hasSessionCookie ?? false} />
      </InitialLangProvider>
      {/* Voice operation is patient section ONLY (owner rule
          2026-12-23): IdleVoiceOperator mounts solely for patient/
          family sessions, so partner/ASHA/admin panels never render
          the mic nor download its chunk. Self-hides when Voice
          Operation is OFF and on the patient home/voice screens
          where the giant hero mic lives. */}
      <IdleVoiceOperator />
    </ErrorBoundary>
  )
}

function AppShellInner({ hasSessionCookie, googleClientId, partnerRole }: AppShellInitial & { hasSessionCookie: boolean }) {
  const t = useT()
  // Error reporting loads at idle, off the LCP critical path.
  React.useEffect(() => {
    const load = () => { void import('../../../sentry.client.config').catch(() => {}) }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(load, { timeout: 5000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(load, 3000)
    return () => window.clearTimeout(id)
  }, [])
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const legalPage = useAppStore((s) => s.legalPage)
  const authView = useAppStore((s) => s.authView)
  const pathname = usePathname() ?? '/'
  const ashaPanel = useAshaPanelEnabled()
  const router = useRouter()

  // Session/cart are memory-only (HIGH 25, no PHI in localStorage): after
  // a reload the session is restored from the httpOnly auth cookie.
  // Guard decisions wait for that restore so a signed-in deep link never
  // flashes /login or bounces through the guard.
  const [hydrated, setHydrated] = React.useState(false)
  React.useEffect(() => {
    let cancelled = false
    // Bounded restore (re-audit 2026-12-24): a hanging /auth restore
    // left /pharmacy-register -> /partner-apply on a blank skeleton
    // page forever. After 6s the shell renders the anonymous screen;
    // a late restore still sets the session and the guard re-routes.
    const timer = window.setTimeout(() => { if (!cancelled) setHydrated(true) }, 6000)
    ;(async () => {
      try {
        if (!useAppStore.getState().session) {
          const { restoreSessionFromCookie } = await import('@/lib/client-session')
          await restoreSessionFromCookie()
        }
      } catch {
        // Restore failed: anonymous screen, never a stuck skeleton.
      }
      if (!cancelled) setHydrated(true)
    })()
    return () => { cancelled = true; window.clearTimeout(timer) }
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

  // Signed-in app namespaces live in the full English dictionary,
  // which is no longer in first-load JS (en-core seed only). Fetch it
  // as soon as a session exists; auth/public pages never pay for it.
  React.useEffect(() => {
    if (session) void loadFullEnglish()
  }, [session])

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

  // Anonymous auth routes server-render the real screen (LCP): the
  // page passes hasSessionCookie from the request, and with no cookie
  // there is no session to restore, so gating on `hydrated` only
  // painted "Loading…" until all JS + the /auth restore landed. With
  // a cookie present the old behaviour stands — loading state until
  // restore decides, so a signed-in user never flashes /login.
  const ssrAuth = route.kind === 'auth' && !session && !hasSessionCookie

  const redirecting =
    (!hydrated && !ssrAuth) ||
    ((route.kind === 'app' || route.kind === 'unknown-protected') &&
      (!session || !route.roles.includes(session.role) || route.kind === 'unknown-protected')) ||
    (route.kind === 'auth' && !!session && route.authView !== 'forgot' && route.authView !== 'reset')

  if (redirecting) return <ShellLoading />

  // First-login forced password change (admin-created ID on a temporary
  // password): no dashboard until the user sets their own password.
  // Forgot/reset stay reachable — resetting also clears the flag.
  if (session?.role === 'ASHA_WORKER' && ashaPanel.loaded && !ashaPanel.enabled) {
    return (
      <div className="sw-shell-bg flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center text-foreground" role="alert">
        <p className="text-xl font-semibold">ASHA panel abhi band hai</p>
        <p className="max-w-sm text-base text-muted-foreground">Admin ne ASHA panel band kiya hai. Aapka data surakshit hai — panel chalu hote hi sab waisa hi milega.</p>
        <button type="button" onClick={() => { void performLogout() }} className="min-h-12 rounded-full bg-[#0b3b36] px-6 text-base font-semibold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
          {t('common.logout')}
        </button>
      </div>
    )
  }

  if (session && !(route.kind === 'auth' && (route.authView === 'forgot' || route.authView === 'reset'))) {
    if ((session as any).mustChangePassword) {
      return <ForcedPasswordGate>{null}</ForcedPasswordGate>
    }
  }

  // Auth views — when session is null, route by authView (synced from
  // URL). Before hydration the store still holds its default, so the
  // SSR'd anonymous screen must derive the view from the route itself.
  if (!session) {
    const effectiveAuthView = ssrAuth && route.kind === 'auth' ? route.authView : authView
    if (effectiveAuthView === 'forgot') return <ForgotPasswordScreen />
    if (effectiveAuthView === 'reset') return <ResetPasswordScreen />
    if (effectiveAuthView === 'register') return <PatientRegisterScreen googleClientId={googleClientId} />
    if (effectiveAuthView === 'partner-apply') return <RegisterRequestScreen initialRole={partnerRole} />
    if (effectiveAuthView === 'pharmacy-register' || view === 'pharmacy-register') return <PharmacyRegisterWithFooter legalPage={legalPage} />
    return <LoginScreen googleClientId={googleClientId} />
  }

  return (
    <QueryProvider>
    <RealtimeProvider>
      <ServiceWorkerRegister />
      <FcmProvider>
          <div className={`app-shell-root sw-shell-bg flex h-dvh flex-col overflow-hidden text-foreground ${session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER ? 'theme-aangan' : 'theme-work'}`}>
            <div className="flex flex-1 min-h-0">
              <Sidebar />
              <div className="flex-1 flex flex-col min-w-0">
                <Topbar />
                <OfflineBanner />
                {/* Bottom padding clears nav + safe-area + the 48px chat FAB, so
                    the last card/footer can always scroll fully clear of both. */}
                <main id="main-content" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-thin pb-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+4.5rem)] outline-none min-[600px]:pb-24">
                  <div className="mx-auto w-full min-w-0 max-w-6xl px-4 py-4 min-[600px]:py-6 min-[1200px]:max-w-7xl">
                    <KeyboardShortcuts />
                    <UniversalSwitcher />
                    <PageTransition pathname={pathname}>
                      <React.Suspense fallback={<ViewSkeleton label={t('pubv2.loading')} />}>
                        <ViewRenderer />
                      </React.Suspense>
                    </PageTransition>
                  </div>
                  {/* Footer lives inside the scroll area (not pinned under
                      the fixed bottom nav); main's pb clears nav+safe-area
                      so every footer link scrolls fully into reach. */}
                  {/* Policy/legal only in Settings (big-company pattern, all panels) */}
                </main>
              </div>
            </div>

            <MobileNav />
          </div>
        <LegalDialog page={legalPage} />
      </FcmProvider>
    </RealtimeProvider>
    </QueryProvider>
  )
}

/** VoiceOperator mounted at idle (chunk off the LCP critical path),
 *  patient/family sessions only — voice never enters work panels. */
function IdleVoiceOperator() {
  const role = useAppStore((s) => s.session?.role)
  const [ready, setReady] = React.useState(false)
  React.useEffect(() => {
    const mount = () => setReady(true)
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(mount, { timeout: 3000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(mount, 2000)
    return () => window.clearTimeout(id)
  }, [])
  if (role !== ROLES.PATIENT && role !== ROLES.FAMILY_MEMBER) return null
  return ready ? <VoiceOperator /> : null
}

/** Fade/slide the incoming view on navigation. Restarts the CSS
 *  animation via reflow instead of keying by pathname — keying would
 *  remount the whole role view (losing local state) on every route
 *  change. Reduced-motion stills it in globals. */
function PageTransition({ pathname, children }: { pathname: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const first = React.useRef(true)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    if (first.current) {
      first.current = false
      el.classList.add('sw-page-enter')
      return
    }
    el.classList.remove('sw-page-enter')
    void el.offsetWidth
    el.classList.add('sw-page-enter')
  }, [pathname])
  return (
    <div ref={ref} className="min-w-0">
      {children}
    </div>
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
      className="sw-shell-bg flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center text-foreground"
      role="status"
      aria-busy="true"
      aria-label={t('pubv2.loading')}
    >
      <div className="relative flex size-20 items-center justify-center">
        <span aria-hidden className="absolute inset-0 rounded-full border-2 border-dashed border-sw-olive/40 motion-safe:animate-[sw-stitch-spin_14s_linear_infinite]" />
        <span aria-hidden className="absolute inset-2 rounded-full bg-sw-mint" />
        <span className="sw-float relative flex size-12 items-center justify-center rounded-full bg-sw-forest text-sw-lime shadow-[0_16px_32px_-16px_rgb(11_61_42/0.6)]">
          <HeartPulse className="h-6 w-6" />
        </span>
      </div>
      <p className="text-2xl font-semibold tracking-[-0.02em]">
        {t('app.name')}
        <span aria-hidden className="text-sw-olive">.</span>
      </p>
      <p className="flex items-center gap-2 text-base text-muted-foreground">
        {t('pubv2.loading')}
        <span aria-hidden className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-1.5 rounded-full bg-sw-olive motion-safe:animate-pulse"
              style={{ animationDelay: `${i * 180}ms` }}
            />
          ))}
        </span>
      </p>
      <div aria-hidden className="mt-2 w-full max-w-sm space-y-3">
        <div className="sw-skeleton h-4 w-2/3 rounded-full" />
        <div className="sw-skeleton h-24 w-full rounded-sheet" />
      </div>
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

const SETTINGS_VIEWS = new Set(['settings', 'doc-settings', 'lab-settings', 'del-settings', 'asha-settings', 'admin-settings'])

function ViewRenderer() {
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  if (!session) return null
  // Same compact font/density as pharmacy in every panel (.ph-sec);
  // pharmacy views already carry it per-section.
  const wrap = (node: React.ReactNode) =>
    session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST || view === 'ph-assisted'
      ? <>{node}</>
      : <div className="ph-sec min-w-0">{node}</div>
  if (SETTINGS_VIEWS.has(view)) return wrap(<PanelSettings />)
  if (session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) return wrap(<PatientViews />)
  // ASHA ka apna panel /asha hai; purana assisted-ordering kaam sirf
  // ph-assisted view par pharmacy shell se chalta rahe (route guard bhi
  // ASHA ko sirf /pharmacy/assisted tak jaane deta hai — routes.ts).
  if (session.role === 'ASHA_WORKER') return view === 'ph-assisted' ? <PharmacyViews /> : wrap(<AshaViews />)
  if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) return <PharmacyViews />
  if (session.role === ROLES.DOCTOR) return wrap(<DoctorViews />)
  if (session.role === ROLES.DELIVERY_PARTNER) return wrap(<DeliveryViews />)
  if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN || session.role === 'SUPPORT_AGENT') return wrap(<AdminViews />)
  if (session.role === ROLES.LAB_ADMIN || session.role === 'LAB_OPERATOR') return wrap(<LabViews />)
  return <UnknownRole />
}

function UnknownRole() {
  const t = useT()
  return (
    <div role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 p-6 text-center">
      <p className="text-lg font-bold text-destructive">{t('common.error')}</p>
      <p className="mt-1 text-base text-sw-muted">{t('footer.support')}</p>
    </div>
  )
}

function Footer() {
  const t = useT()
  return (
    <footer className="sw-rail mt-8 rounded-t-sheet px-4 py-6 text-sw-cream">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 min-[1200px]:max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-3 text-base text-sw-cream/80">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
              <HeartPulse className="h-4.5 w-4.5" />
            </div>
            <span className="text-lg font-semibold tracking-[-0.02em] text-sw-cream">Swasth<span aria-hidden className="text-sw-lime">.</span></span>
            <span aria-hidden className="text-sw-cream/40">·</span>
            <span className="leading-snug">{t('footer.made')}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-1 border-t border-white/10 pt-3 text-base text-sw-cream/75 [&_a]:inline-flex [&_a]:min-h-12 [&_a]:items-center [&_a]:rounded-full [&_a]:px-3 [&_a]:transition-colors [&_a:hover]:bg-white/10 [&_a:hover]:text-white">
          <LegalLink page="privacy"><span className="inline-flex items-center gap-1.5"><FileText className="h-4 w-4" /> {t('footer.privacy')}</span></LegalLink>
          <LegalLink page="terms"><span className="inline-flex items-center gap-1.5"><FileText className="h-4 w-4" /> {t('footer.terms')}</span></LegalLink>
          <LegalLink page="refund"><span className="inline-flex items-center gap-1.5"><RotateCcw className="h-4 w-4" /> {t('footer.refund')}</span></LegalLink>
          <LegalLink page="shipping"><span className="inline-flex items-center gap-1.5"><Truck className="h-4 w-4" /> {t('footer.shipping')}</span></LegalLink>
          <LegalLink page="disclaimer"><span className="inline-flex items-center gap-1.5"><Lock className="h-4 w-4" /> {t('footer.disclaimer')}</span></LegalLink>
          <LegalLink page="accessibility"><span className="inline-flex items-center gap-1.5"><Eye className="h-4 w-4" /> {t('footer.accessibility')}</span></LegalLink>
          <LegalLink page="cookie"><span className="inline-flex items-center gap-1.5"><Cookie className="h-4 w-4" /> {t('footer.cookie')}</span></LegalLink>
          <LegalLink page="acceptable-use"><span className="inline-flex items-center gap-1.5"><Scale className="h-4 w-4" /> {t('footer.acceptableUse')}</span></LegalLink>
          <LegalLink page="security"><span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4" /> {t('footer.security')}</span></LegalLink>
          <LegalLink page="responsible-disclosure"><span className="inline-flex items-center gap-1.5"><ShieldAlert className="h-4 w-4" /> {t('footer.disclosure')}</span></LegalLink>
        </div>
      </div>
    </footer>
  )
}


