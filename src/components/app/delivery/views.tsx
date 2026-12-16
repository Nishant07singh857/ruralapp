'use client'

// Perf: delivery first load = dashboard only; order detail (with its
// cold-chain panel) is a lazy chunk fetched on first navigation
// (skeleton while loading), the same pattern patient/admin views use.
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Skeleton } from '@/components/ui/skeleton'
import { DeliveryDashboard } from './dashboard'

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


const DeliveryOrderDetail = lazyView(() => import('./order-detail').then(m => m.DeliveryOrderDetail))

export function DeliveryViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'del-dashboard': return <DeliveryDashboard />
    case 'del-order-detail': return <DeliveryOrderDetail />
    default: return <DeliveryDashboard />
  }
}
