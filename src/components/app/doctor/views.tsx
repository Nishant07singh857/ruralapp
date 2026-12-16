'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { DocDashboard } from './dashboard'
import { DocPatients } from './patients'
import { DocPrescriptions } from './prescriptions'
import { DocCreateRx } from './create-rx'
import { DocAppointmentsView } from './appointments'
import { DocSubscriptionView } from './subscription'
import { DocClinicSetup } from './clinic-setup'
import dynamic from 'next/dynamic'
const ConsultRoomView = dynamic(() => import('@/components/app/common/consult-room').then(m => m.ConsultRoomView), { ssr: false })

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

