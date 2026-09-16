'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { PatientHome } from './home'
import { FindMedicine } from './find-medicine'
import { MedicineDetail } from './medicine-detail'
import { PharmaciesView } from './pharmacies'
import { PrescriptionsView } from './prescriptions'
import { RequestCreate } from './request-create'
import { RequestList } from './request-list'
import { RequestDetail } from './request-detail'
import { OrdersView } from './orders'
import { OrderDetail } from './order-detail'
import { CartView } from './cart'
import { CheckoutView } from './checkout'
import { FamilyView } from './family'
import { RecordsView } from './records'
import { DoctorsView } from './doctors'

export function PatientViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'home': return <PatientHome />
    case 'find-medicine': return <FindMedicine />
    case 'medicine-detail': return <MedicineDetail />
    case 'pharmacies': return <PharmaciesView />
    case 'prescriptions': return <PrescriptionsView />
    case 'request-create': return <RequestCreate />
    case 'request-list': return <RequestList />
    case 'request-detail': return <RequestDetail />
    case 'orders': return <OrdersView />
    case 'order-detail': return <OrderDetail />
    case 'cart': return <CartView />
    case 'checkout': return <CheckoutView />
    case 'family': return <FamilyView />
    case 'records': return <RecordsView />
    case 'doctors': return <DoctorsView />
    default: return <PatientHome />
  }
}
