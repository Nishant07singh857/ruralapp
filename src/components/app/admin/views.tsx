'use client'

// Perf (10/10): each admin view is its own lazy chunk — recharts (the
// second-largest chunk) loads only for dashboard/analytics, not for
// every admin screen. Skeleton while a chunk loads.
import '@/components/app/pharmacy/pharmacy.css'
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { Skeleton } from '@/components/ui/skeleton'
import { useT } from '@/components/app/common/use-t'

function ViewSkeleton() {
  const t = useT()
  return (
    <div className="space-y-4 pb-6" role="status" aria-busy="true" aria-label={t('admin4.views.loading')}>
      <div className="relative overflow-hidden rounded-sheet bg-gradient-to-br from-sw-forest-deep via-sw-forest to-sw-forest-deep p-4 sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -end-24 -top-32 size-80 rounded-full bg-sw-lime/15" />
        <Skeleton className="relative h-5 w-32 rounded-full bg-sw-cream/25" />
        <Skeleton className="relative mt-3 h-6 w-2/3 max-w-md rounded-full bg-sw-cream/25" />
        <Skeleton className="relative mt-2 h-4 w-1/2 max-w-sm rounded-full bg-sw-cream/20" />
        <div className="relative mt-4 grid grid-cols-2 gap-6 border-t border-sw-cream/15 pt-5 sm:grid-cols-4">
          <Skeleton className="h-12 w-full rounded-card bg-sw-cream/20" />
          <Skeleton className="h-12 w-full rounded-card bg-sw-cream/20" />
          <Skeleton className="h-12 w-full rounded-card bg-sw-cream/20" />
          <Skeleton className="h-12 w-full rounded-card bg-sw-cream/20" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="sw-skeleton h-28 w-full rounded-sheet border border-sw-hairline" />
        <Skeleton className="sw-skeleton h-28 w-full rounded-sheet border border-sw-hairline" />
        <Skeleton className="sw-skeleton h-28 w-full rounded-sheet border border-sw-hairline" />
      </div>
    </div>
  )
}

const AdminDashboard = dynamic(() => import('./dashboard').then(m => m.AdminDashboard), { ssr: false, loading: ViewSkeleton })
const AdminUsers = dynamic(() => import('./users').then(m => m.AdminUsers), { ssr: false, loading: ViewSkeleton })
const AdminPharmacies = dynamic(() => import('./pharmacies').then(m => m.AdminPharmacies), { ssr: false, loading: ViewSkeleton })
const AdminMedicines = dynamic(() => import('./medicines').then(m => m.AdminMedicines), { ssr: false, loading: ViewSkeleton })
const AdminOrders = dynamic(() => import('./orders').then(m => m.AdminOrders), { ssr: false, loading: ViewSkeleton })
const AdminAudit = dynamic(() => import('./audit').then(m => m.AdminAudit), { ssr: false, loading: ViewSkeleton })
const AdminAnalytics = dynamic(() => import('./analytics').then(m => m.AdminAnalytics), { ssr: false, loading: ViewSkeleton })
const AdminSupportView = dynamic(() => import('./support').then(m => m.AdminSupportView), { ssr: false, loading: ViewSkeleton })
const AdminFraudView = dynamic(() => import('./fraud').then(m => m.AdminFraudView), { ssr: false, loading: ViewSkeleton })
const AdminCouponsView = dynamic(() => import('./coupons').then(m => m.AdminCouponsView), { ssr: false, loading: ViewSkeleton })
const AdminReviews = dynamic(() => import('./reviews').then(m => m.AdminReviews), { ssr: false, loading: ViewSkeleton })
const AdminSettlementsView = dynamic(() => import('./settlements').then(m => m.AdminSettlementsView), { ssr: false, loading: ViewSkeleton })
const AdminPrivacyQueue = dynamic(() => import('./privacy-queue').then(m => m.AdminPrivacyQueue), { ssr: false, loading: ViewSkeleton })
const AdminVerifyQueue = dynamic(() => import('./verify-queue').then(m => m.AdminVerifyQueue), { ssr: false, loading: ViewSkeleton })

export function AdminViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'admin-dashboard': return <AdminDashboard />
    case 'admin-users': return <AdminUsers />
    case 'admin-pharmacies': return <AdminPharmacies />
    case 'admin-medicines': return <AdminMedicines />
    case 'admin-orders': return <AdminOrders />
    case 'admin-audit': return <AdminAudit />
    case 'admin-analytics': return <AdminAnalytics />
    case 'admin-support': return <AdminSupportView />
    case 'admin-fraud': return <AdminFraudView />
    case 'admin-coupons': return <AdminCouponsView />
    case 'admin-reviews': return <AdminReviews />
    case 'admin-settlements': return <AdminSettlementsView />
    case 'admin-privacy': return <AdminPrivacyQueue />
    case 'admin-verify': return <AdminVerifyQueue embedded />
    default: return <AdminDashboard />
  }
}
