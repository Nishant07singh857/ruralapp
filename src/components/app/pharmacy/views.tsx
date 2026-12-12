'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { PhDashboard } from './dashboard'
import { PhRequests } from './requests'
import { PhRequestDetail } from './request-detail'
import { PhOrders } from './orders'
import { PhOrderDetail } from './order-detail'
import { PhInventory } from './inventory'
import { PhInventoryAdd } from './inventory-add'
import { PhInventoryImportView } from './inventory-import'
import { PhCustomers } from './customers'
import { PhEarnings } from './earnings'
import { PhForecastView } from './forecast'
import { PhSubscriptionView } from './subscription'
import dynamic from 'next/dynamic'
const AssistedOrderView = dynamic(() => import('./assisted-order').then(m => m.AssistedOrderView), { ssr: false })

export function PharmacyViews() {
  const view = useAppStore((s) => s.view)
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
    default: return <PhDashboard />
  }
}
