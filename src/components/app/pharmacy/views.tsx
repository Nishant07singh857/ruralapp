'use client'

// Perf: pharmacy first load = dashboard only. Every other screen is a
// lazy chunk fetched on first navigation (skeleton while loading), the
// same pattern patient/admin views already use — previously all 12
// pharmacy screens were one static chunk downloaded to see the dashboard.
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { SkeletonRows } from './ui'
import { PhDashboard } from './dashboard'
import { usePhLargeText } from './pharmacy-utils'
import './pharmacy.css'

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


const PhRequests = lazyView(() => import('./requests').then(m => m.PhRequests))
const PhRequestDetail = lazyView(() => import('./request-detail').then(m => m.PhRequestDetail))
const PhOrders = lazyView(() => import('./orders').then(m => m.PhOrders))
const PhOrderDetail = lazyView(() => import('./order-detail').then(m => m.PhOrderDetail))
const PhInventory = lazyView(() => import('./inventory').then(m => m.PhInventory))
const PhInventoryAdd = lazyView(() => import('./inventory-add').then(m => m.PhInventoryAdd))
const PhInventoryImportView = lazyView(() => import('./inventory-import').then(m => m.PhInventoryImportView))
const PhCustomers = lazyView(() => import('./customers').then(m => m.PhCustomers))
const PhEarnings = lazyView(() => import('./earnings').then(m => m.PhEarnings))
const PhForecastView = lazyView(() => import('./forecast').then(m => m.PhForecastView))
const PhSubscriptionView = lazyView(() => import('./subscription').then(m => m.PhSubscriptionView))
const AssistedOrderView = lazyView(() => import('./assisted-order').then(m => m.AssistedOrderView))
const PhSettings = lazyView(() => import('./settings').then(m => m.PhSettings))

export function PharmacyViews() {
  const view = useAppStore((s) => s.view)
  const largeText = usePhLargeText()
  return <div className={largeText ? 'ph-large-text' : undefined}>{renderView(view)}</div>
}

function renderView(view: ReturnType<typeof useAppStore.getState>['view']) {
  switch (view) {
    case 'ph-dashboard': return <PhDashboard />
    case 'ph-requests': return <PhRequests />
    case 'ph-request-detail': return <PhRequestDetail />
    case 'ph-orders': return <PhOrders />
    case 'ph-order-detail': return <PhOrderDetail />
    case 'ph-inventory': return <PhInventory />
    case 'ph-inventory-add': return <PhInventoryAdd />
    case 'ph-inventory-import': return <PhInventoryImportView />
    case 'ph-customers': return <PhCustomers />
    case 'ph-assisted': return <AssistedOrderView />
    case 'ph-earnings': return <PhEarnings />
    case 'ph-forecast': return <PhForecastView />
    case 'ph-subscription': return <PhSubscriptionView />
    case 'ph-settings': return <PhSettings />
    default: return <PhDashboard />
  }
}
