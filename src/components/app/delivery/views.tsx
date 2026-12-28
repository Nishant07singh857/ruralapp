'use client'

// Perf: delivery first load = dashboard only; order detail (with its
// cold-chain panel) is a lazy chunk fetched on first navigation
// (skeleton while loading), the same pattern patient/admin views use.
import '@/components/app/pharmacy/pharmacy.css'
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { SkeletonRows } from './ui'
import { DeliveryDashboard } from './dashboard'

function ViewSkeleton() {
  const t = useT()
  return (
    <div className="mx-auto w-full max-w-6xl pb-10">
      <SkeletonRows label={t('common.loading')} />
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
    case 'del-orders': return <DeliveryDashboard mode="orders" />
    case 'del-order-detail': return <DeliveryOrderDetail />
    default: return <DeliveryDashboard />
  }
}
