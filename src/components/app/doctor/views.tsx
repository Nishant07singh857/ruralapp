'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { DocDashboard } from './dashboard'
import { DocPatients } from './patients'
import { DocPrescriptions } from './prescriptions'
import { DocCreateRx } from './create-rx'

export function DoctorViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'doc-dashboard': return <DocDashboard />
    case 'doc-patients': return <DocPatients />
    case 'doc-prescriptions': return <DocPrescriptions />
    case 'doc-create-rx': return <DocCreateRx />
    default: return <DocDashboard />
  }
}
