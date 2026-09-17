'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { DeliveryDashboard } from './dashboard'
import { DeliveryOrderDetail } from './order-detail'

export function DeliveryViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'del-dashboard': return <DeliveryDashboard />
    case 'del-order-detail': return <DeliveryOrderDetail />
    default: return <DeliveryDashboard />
  }
}
