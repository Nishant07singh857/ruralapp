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
import { LabsView } from './labs'
import { LabBookingView } from './lab-booking'
import { LabOrdersView } from './lab-orders'
import { AppointmentsView } from './appointments'
import { BookAppointmentView } from './book-appointment'
import { ReviewsView } from './reviews'
import { SupportView } from './support'
import { ConsentsView } from './consents'
import { PrescriptionOcrView } from './prescription-ocr'
import { VoiceOrderView } from './voice-order'
import { ReferralsView } from './referrals'
import { RefillsView } from './refills'
import { CarePlanView } from './care-plan'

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
    case 'labs': return <LabsView />
    case 'lab-booking': return <LabBookingView />
    case 'lab-orders': return <LabOrdersView />
    case 'appointments': return <AppointmentsView />
    case 'book-appointment': return <BookAppointmentView />
    case 'reviews': return <ReviewsView />
    case 'support': return <SupportView />
    case 'consents': return <ConsentsView />
    case 'prescription-ocr': return <PrescriptionOcrView />
    case 'voice-order': return <VoiceOrderView />
    case 'referrals': return <ReferralsView />
    case 'refills': return <RefillsView />
    case 'care-plan': return <CarePlanView />
    default: return <PatientHome />
  }
}
