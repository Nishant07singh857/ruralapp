'use client'

// Perf: doctor first load = dashboard only. Every other screen is a
// lazy chunk fetched on first navigation (skeleton while loading), the
// same pattern patient/admin views already use — previously all doctor
// screens (incl. the large create-rx) were one static chunk.
import '@/components/app/pharmacy/pharmacy.css'
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Skeleton } from '@/components/ui/skeleton'
import { DocDashboard } from './dashboard'

function ViewSkeleton() {
  const t = useT()
  return (
    <div
      className="mx-auto w-full max-w-6xl space-y-6 pb-10"
      role="status"
      aria-busy="true"
      aria-label={t('common.loading')}
    >
      <div className="space-y-3">
        <Skeleton className="h-4 w-28 rounded-full bg-sw-sage" />
        <Skeleton className="h-10 w-2/3 max-w-md rounded-full bg-sw-sage sm:h-12" />
        <Skeleton className="h-5 w-1/2 max-w-sm rounded-full bg-sw-sage" />
      </div>
      <Skeleton className="h-44 w-full rounded-sheet bg-sw-mint" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-32 w-full rounded-card bg-sw-sage" />
        <Skeleton className="h-32 w-full rounded-card bg-sw-sage" />
        <Skeleton className="hidden h-32 w-full rounded-card bg-sw-sage xl:block" />
        <Skeleton className="hidden h-32 w-full rounded-card bg-sw-sage xl:block" />
      </div>
      <div className="space-y-3 rounded-sheet border border-sw-hairline bg-sw-card p-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="size-12 shrink-0 rounded-full bg-sw-mint" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-1/2 rounded-full bg-sw-sage" />
              <Skeleton className="h-4 w-1/3 rounded-full bg-sw-sage" />
            </div>
            <Skeleton className="h-8 w-20 shrink-0 rounded-full bg-sw-sage" />
          </div>
        ))}
      </div>
    </div>
  )
}

function lazyView(loader: () => Promise<React.ComponentType>) {
  return dynamic(loader, { ssr: false, loading: ViewSkeleton })
}


const DocPatients = lazyView(() => import('./patients').then(m => m.DocPatients))
const DocPrescriptions = lazyView(() => import('./prescriptions').then(m => m.DocPrescriptions))
const DocCreateRx = lazyView(() => import('./create-rx').then(m => m.DocCreateRx))
const DocAppointmentsView = lazyView(() => import('./appointments').then(m => m.DocAppointmentsView))
const DocSubscriptionView = lazyView(() => import('./subscription').then(m => m.DocSubscriptionView))
const DocClinicSetup = lazyView(() => import('./clinic-setup').then(m => m.DocClinicSetup))
const ConsultRoomView = lazyView(() => import('@/components/app/common/consult-room').then(m => m.ConsultRoomView))

export function DoctorViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'doc-dashboard': return <DocDashboard />
    case 'doc-appointments': return <DocAppointmentsView />
    // Consult room itself lives in common/ (shared with patient) and is
    // already Clevaro-styled; only the doctor-side wrapper is restyled.
    case 'doc-consult-room':
      return (
        <div className="min-w-0 rounded-sheet bg-[linear-gradient(180deg,var(--sw-mint)_0%,transparent_340px)] p-3 pb-6 text-sw-ink motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 sm:p-6">
          <ConsultRoomView />
        </div>
      )
    case 'doc-patients': return <DocPatients />
    case 'doc-prescriptions': return <DocPrescriptions />
    case 'doc-create-rx': return <DocCreateRx />
    case 'doc-subscription': return <DocSubscriptionView />
    case 'doc-clinic-setup': return <DocClinicSetup />
    default: return <DocDashboard />
  }
}
