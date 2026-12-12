'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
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
const LoginScreen = dynamic(() => import('@/components/app/login').then(m => m.LoginScreen))
const PharmacyRegisterScreen = dynamic(() => import('@/components/app/pharmacy-register').then(m => m.PharmacyRegisterScreen))
const ForgotPasswordScreen = dynamic(() => import('@/components/app/auth/forgot-password').then(m => m.ForgotPasswordScreen))
const ResetPasswordScreen = dynamic(() => import('@/components/app/auth/reset-password').then(m => m.ResetPasswordScreen))
import { LegalDialog, LegalLink } from '@/components/app/common/legal'
import { ErrorPage, ErrorBoundary } from '@/components/app/common/error-pages'
import { useT } from '@/components/app/common/use-t'
import { HeartPulse, Phone, ShieldCheck, FileText, Lock, Truck, RotateCcw, Cookie, Eye, Scale, ShieldAlert } from 'lucide-react'
import { ROLES } from '@/lib/constants';

export function AppShell() {
  return (
    <ErrorBoundary>
      <AppShellInner />
    </ErrorBoundary>
  )
}

function AppShellInner() {
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const legalPage = useAppStore((s) => s.legalPage)
  const authView = useAppStore((s) => s.authView)

  // Initialize theme from store on mount
  const theme = useAppStore((s) => s.theme)
  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }
  }, [theme])

  // Auth views â€” when session is null, route by authView
  if (!session) {
    if (authView === 'forgot') return <ForgotPasswordScreen />
    if (authView === 'reset') return <ResetPasswordScreen />
    if (authView === 'pharmacy-register' || view === 'pharmacy-register') return <PharmacyRegisterWithFooter legalPage={legalPage} />
    return <LoginScreen />
  }

  return (
    <RealtimeProvider>
      <FcmProvider>
        <OfflineGate>
          <div className="min-h-screen app-sticky-footer-wrapper">
            {/* Emergency banner */}
            <EmergencyBanner />

            <div className="flex flex-1 min-h-0">
              <Sidebar />
              <div className="flex-1 flex flex-col min-w-0">
                <Topbar />
                <main className="flex-1 overflow-y-auto scrollbar-thin pb-16 md:pb-0">
                  <div className="mx-auto max-w-6xl px-4 py-4 md:py-6">
                    <React.Suspense fallback={<div>Loading...</div>}>
                      <ViewRenderer />
                    </React.Suspense>
                  </div>
                </main>
              </div>
            </div>

            <Footer />
            <MobileNav />
            <ChatWidget />
          </div>
        </OfflineGate>
        <LegalDialog page={legalPage} />
      </FcmProvider>
    </RealtimeProvider>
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
  if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) return <PharmacyViews />
  if (session.role === ROLES.DOCTOR) return <DoctorViews />
  if (session.role === ROLES.DELIVERY_PARTNER) return <DeliveryViews />
  if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN) return <AdminViews />
    if (session.role === ROLES.LAB_ADMIN) return <LabViews />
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
    const interval = setInterval(() => {
      if (offlineSinceRef.current != null) {
        setShowOffline(Date.now() - offlineSinceRef.current >= 5000)
      } else {
        setShowOffline(false)
      }
    }, 500)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      clearInterval(interval)
    }
  }, [])

  if (showOffline) {
    return <ErrorPage type="offline" onRetry={() => window.location.reload()} />
  }
  return <>{children}</>
}

function EmergencyBanner() {
  const t = useT()
  return (
    <div className="bg-rose-600 text-white text-xs sm:text-sm py-1.5 px-4 flex items-center justify-center gap-2 animate-pulse-soft">
      <ShieldCheck className="h-3.5 w-3.5" />
      <span className="font-medium">{t('emergency.banner')}</span>
    </div>
  )
}

function Footer() {
  const t = useT()
  return (
    <footer className="app-sticky-footer border-t border-border/60 bg-muted/30 py-4 px-4">
      <div className="mx-auto max-w-6xl flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <div className="h-6 w-6 rounded-md bg-primary text-primary-foreground flex items-center justify-center">
              <HeartPulse className="h-3.5 w-3.5" />
            </div>
            <span className="font-medium text-foreground">Swasth</span>
            <span>Â·</span>
            <span>{t('footer.made')}</span>
          </div>
          <a href="tel:112" className="hover:underline flex items-center gap-1 text-rose-600 font-medium">
            <Phone className="h-3 w-3" /> 112
          </a>
        </div>
        <div className="flex items-center gap-3 flex-wrap justify-center text-xs text-muted-foreground">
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


