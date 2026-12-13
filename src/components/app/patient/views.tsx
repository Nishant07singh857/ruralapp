'use client'

// Perf (10/10): patient first load = shell + home only. Every other view
// is a lazy chunk fetched on first navigation (skeleton while loading),
// so a rural phone on 4G does not download OCR/voice/labs/care-plan code
// to see the home screen. Previously all 28 views were one static chunk.
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { PatientHome } from './home'
import { Skeleton } from '@/components/ui/skeleton'

function ViewSkeleton() {
  return (
    <div className="space-y-3 p-4" aria-label="Loading">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  )
}

function lazyView(loader: () => Promise<React.ComponentType>) {
  return dynamic(loader, { ssr: false, loading: ViewSkeleton })
}

const FindMedicine = lazyView(() => import('./find-medicine').then(m => m.FindMedicine))
const MedicineDetail = lazyView(() => import('./medicine-detail').then(m => m.MedicineDetail))
const PharmaciesView = lazyView(() => import('./pharmacies').then(m => m.PharmaciesView))
const PrescriptionsView = lazyView(() => import('./prescriptions').then(m => m.PrescriptionsView))
const RequestCreate = lazyView(() => import('./request-create').then(m => m.RequestCreate))
const RequestList = lazyView(() => import('./request-list').then(m => m.RequestList))
const RequestDetail = lazyView(() => import('./request-detail').then(m => m.RequestDetail))
const OrdersView = lazyView(() => import('./orders').then(m => m.OrdersView))
const OrderDetail = lazyView(() => import('./order-detail').then(m => m.OrderDetail))
const CartView = lazyView(() => import('./cart').then(m => m.CartView))
const CheckoutView = lazyView(() => import('./checkout').then(m => m.CheckoutView))
const FamilyView = lazyView(() => import('./family').then(m => m.FamilyView))
const RecordsView = lazyView(() => import('./records').then(m => m.RecordsView))
const DoctorsView = lazyView(() => import('./doctors').then(m => m.DoctorsView))
const LabsView = lazyView(() => import('./labs').then(m => m.LabsView))
const LabBookingView = lazyView(() => import('./lab-booking').then(m => m.LabBookingView))
const LabOrdersView = lazyView(() => import('./lab-orders').then(m => m.LabOrdersView))
const AppointmentsView = lazyView(() => import('./appointments').then(m => m.AppointmentsView))
const BookAppointmentView = lazyView(() => import('./book-appointment').then(m => m.BookAppointmentView))
const ReviewsView = lazyView(() => import('./reviews').then(m => m.ReviewsView))
const SupportView = lazyView(() => import('./support').then(m => m.SupportView))
const ConsentsView = lazyView(() => import('./consents').then(m => m.ConsentsView))
const PrescriptionOcrView = lazyView(() => import('./prescription-ocr').then(m => m.PrescriptionOcrView))
const VoiceOrderView = lazyView(() => import('./voice-order').then(m => m.VoiceOrderView))
const ReferralsView = lazyView(() => import('./referrals').then(m => m.ReferralsView))
const RefillsView = lazyView(() => import('./refills').then(m => m.RefillsView))
const CarePlanView = lazyView(() => import('./care-plan').then(m => m.CarePlanView))
const ProfileView = lazyView(() => import('./profile').then(m => m.ProfileView))
const ConsultRoomView = lazyView(() => import('@/components/app/common/consult-room').then(m => m.ConsultRoomView))

export function PatientViews() {
  const view = useAppStore((s) => s.view)
  // Floating mic is the global VoiceOperator (AppShell) — it operates
  // every screen/role, not just patient navigation to the voice page.
  return <PatientViewSwitch view={view} />
}

function PatientViewSwitch({ view }: { view: string }) {
  switch (view) {
    case 'home': return <PatientHome />
    case 'find-medicine': return <FindMedicine />
    case 'medicine-detail': return <MedicineDetail />
    case 'pharmacies': return <PharmaciesView />
    case 'prescriptions': return <PrescriptionsView />
    // Upload lives in the prescriptions screen dialog; deep link must
    // land there, not silently on home (final-audit BROKEN #2).
    case 'prescription-upload': return <PrescriptionsView />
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
    case 'profile': return <ProfileView />
    case 'consult-room': return <ConsultRoomView />
    default: return <PatientHome />
  }
}
