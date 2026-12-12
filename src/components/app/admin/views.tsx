'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { AdminDashboard } from './dashboard'
import { AdminUsers } from './users'
import { AdminPharmacies } from './pharmacies'
import { AdminMedicines } from './medicines'
import { AdminOrders } from './orders'
import { AdminAudit } from './audit'
import { AdminAnalytics } from './analytics'
import { AdminSupportView } from './support'
import { AdminFraudView } from './fraud'
import { AdminCouponsView } from './coupons'
import { AdminReviews } from './reviews'
import { AdminSettlementsView } from './settlements'
import { AdminPrivacyQueue } from './privacy-queue'

export function AdminViews() {
  const view = useAppStore((s) => s.view)
  switch (view) {
    case 'admin-dashboard': return <AdminDashboard />
    case 'admin-users': return <AdminUsers />
    case 'admin-pharmacies': return <AdminPharmacies />
    case 'admin-medicines': return <AdminMedicines />
    case 'admin-orders': return <AdminOrders />
    case 'admin-fraud': return <AdminFraudView />
    case 'admin-coupons': return <AdminCouponsView />
    case 'admin-settlements': return <AdminSettlementsView />
    case 'admin-support': return <AdminSupportView />
    case 'admin-audit': return <AdminAudit />
    case 'admin-analytics': return <AdminAnalytics />
    case 'admin-reviews': return <AdminReviews />
    case 'admin-privacy': return <AdminPrivacyQueue />
    default: return <AdminDashboard />
  }
}
