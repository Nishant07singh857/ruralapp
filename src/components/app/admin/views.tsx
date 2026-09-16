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
    default: return <AdminDashboard />
  }
}
