'use client'

import React from 'react'
import { useAppStore } from '@/store/app-store'
import { LabDashboard } from './dashboard'
import { LabOrdersQueue } from './orders'
import { LabTests } from './tests'

// All lab screens are wired to real APIs (Partition E).
export function LabViews() {
  const view = useAppStore((s) => s.view)

  if (view === 'lab-orders') return <LabOrdersQueue />
  if (view === 'lab-tests') return <LabTests />
  return <LabDashboard />
}
