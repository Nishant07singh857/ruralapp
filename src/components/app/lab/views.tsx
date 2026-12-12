'use client'

import React from 'react'
import { useAppStore } from '@/store/app-store'
import { LabDashboard } from './dashboard'
// import { LabOrders } from './orders'
// import { LabTests } from './tests'

export function LabViews() {
  const view = useAppStore((s) => s.view)
  
  if (view === 'lab-dashboard' || view === 'default') return <LabDashboard />
  // if (view === 'lab-orders') return <LabOrders />
  // if (view === 'lab-tests') return <LabTests />
  
  return <LabDashboard />
}
