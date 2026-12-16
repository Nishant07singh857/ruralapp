'use client'

// Perf: doctor first load = dashboard only. Every other screen is a
// lazy chunk fetched on first navigation (skeleton while loading), the
// same pattern patient/admin views already use — previously all doctor
// screens (incl. the large create-rx) were one static chunk.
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
      <Skeleton className="h-36 w-full rounded-[1.25rem] bg-sw-sage" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-36 w-full rounded-[1.25rem] bg-sw-sage" />
        <Skeleton className="h-36 w-full rounded-[1.25rem] bg-sw-sage" />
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
        <div className="min-w-0 pb-4 text-sw-ink">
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
