'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { RealtimeProvider } from '@/components/app/realtime-provider'
import { LoginScreen } from '@/components/app/login'
import { Sidebar, MobileNav } from '@/components/app/layout/sidebar'
import { Topbar } from '@/components/app/layout/topbar'
import { ChatWidget } from '@/components/app/chat/chat-widget'
import { PatientViews } from '@/components/app/patient/views'
import { PharmacyViews } from '@/components/app/pharmacy/views'
import { DoctorViews } from '@/components/app/doctor/views'
import { AdminViews } from '@/components/app/admin/views'
import { useT } from '@/components/app/common/use-t'
import { HeartPulse, Phone, ShieldCheck, FileText, Lock } from 'lucide-react'

export function AppShell() {
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)

  // Initialize theme from store on mount
  const theme = useAppStore((s) => s.theme)
  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }
  }, [theme])

  if (!session) return <LoginScreen />

  return (
    <RealtimeProvider>
      <div className="min-h-screen app-sticky-footer-wrapper">
        {/* Emergency banner */}
        <EmergencyBanner />

        <div className="flex flex-1 min-h-0">
          <Sidebar />
          <div className="flex-1 flex flex-col min-w-0">
            <Topbar />
            <main className="flex-1 overflow-y-auto scrollbar-thin pb-16 md:pb-0">
              <div className="mx-auto max-w-6xl px-4 py-4 md:py-6">
                <ViewRenderer />
              </div>
            </main>
          </div>
        </div>

        <Footer />
        <MobileNav />
        <ChatWidget />
      </div>
    </RealtimeProvider>
  )
}

function ViewRenderer() {
  const session = useAppStore((s) => s.session)
  if (!session) return null
  if (session.role === 'PATIENT' || session.role === 'FAMILY_MEMBER') return <PatientViews />
  if (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST') return <PharmacyViews />
  if (session.role === 'DOCTOR') return <DoctorViews />
  if (session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') return <AdminViews />
  return null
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
      <div className="mx-auto max-w-6xl flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-primary text-primary-foreground flex items-center justify-center">
            <HeartPulse className="h-3.5 w-3.5" />
          </div>
          <span className="font-medium text-foreground">Swasth</span>
          <span>·</span>
          <span>{t('footer.made')}</span>
        </div>
        <div className="flex items-center gap-3 flex-wrap justify-center">
          <a href="#" className="hover:underline flex items-center gap-1"><FileText className="h-3 w-3" /> {t('footer.privacy')}</a>
          <a href="#" className="hover:underline flex items-center gap-1"><FileText className="h-3 w-3" /> {t('footer.terms')}</a>
          <a href="#" className="hover:underline flex items-center gap-1"><Lock className="h-3 w-3" /> {t('footer.disclaimer')}</a>
          <a href="tel:112" className="hover:underline flex items-center gap-1 text-rose-600 font-medium">
            <Phone className="h-3 w-3" /> 112
          </a>
        </div>
      </div>
    </footer>
  )
}
