'use client'

// Perf: lab first load = dashboard only; orders/tests are lazy chunks
// fetched on first navigation (skeleton while loading), the same pattern
// patient/admin views already use.
// All lab screens are wired to real APIs (Partition E).
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Skeleton } from '@/components/ui/skeleton'
import { LabDashboard } from './dashboard'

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


const LabOrdersQueue = lazyView(() => import('./orders').then(m => m.LabOrdersQueue))
const LabTests = lazyView(() => import('./tests').then(m => m.LabTests))

export function LabViews() {
  const view = useAppStore((s) => s.view)

  if (view === 'lab-orders') return <LabOrdersQueue />
  if (view === 'lab-tests') return <LabTests />
  return <LabDashboard />
}
