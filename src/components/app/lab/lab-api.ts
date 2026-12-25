'use client'

// Client helpers + types for the real lab APIs (Partition E).
// All data comes from /api/v1/lab-orders*.

import { api } from '@/lib/api-client'
import type { NablBadge } from '@/lib/lab'

export interface LabOrderItem {
  id: string
  orderCode: string
  patientId: string
  labId: string
  testId: string
  status: string
  scheduledAt: string
  homeCollection: boolean
  address: string | null
  pincode: string | null
  price: number // paise
  paymentStatus: string
  hasReport: boolean
  reportAvailable: boolean
  createdAt: string
  updatedAt: string
  test: {
    id: string
    name: string
    category: string
    sampleType: string | null
    reportTime: string | null
    fastingRequired: boolean
  }
  lab: { id: string; name: string; address: string; city: string | null }
  patient?: { id: string; name: string | null; phone: string | null } | null
}

export interface LabProfile {
  id: string
  name: string
  verificationStatus: string
  licenceValid: boolean
  licenceBlockReason: string | null
  nabl: NablBadge
}

export interface LabOrdersResponse {
  items: LabOrderItem[]
  total: number
  summary: {
    byStatus: Record<string, number>
    todayBookings: number
    todayBookingsValuePaise: number
  }
  lab?: LabProfile
}

export function fetchLabOrders(status?: string): Promise<LabOrdersResponse> {
  const q = status ? `?status=${encodeURIComponent(status)}&limit=100` : '?limit=100'
  return api.get<LabOrdersResponse>(`/lab-orders${q}`)
}

export function transitionLabOrder(
  orderId: string,
  status: string,
  extra?: { cancelReason?: string; sampleCollectorName?: string },
): Promise<{ order: LabOrderItem }> {
  return api.post(`/lab-orders/${encodeURIComponent(orderId)}/status`, { status, ...extra })
}

/** Multipart report upload (api client is JSON-only, so fetch directly;
 *  the JWT cookie rides along same-origin). */
export async function uploadLabReport(
  orderId: string,
  file: File,
): Promise<{ order: LabOrderItem }> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`/api/v1/lab-orders/${encodeURIComponent(orderId)}/report`, {
    method: 'POST',
    body: form,
    cache: 'no-store',
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.success) {
    throw new Error(json?.error?.message || `Report upload failed (${res.status})`)
  }
  return json.data
}

/** Ownership-checked signed download URL (5 min). Caller opens it. */
function fetchLabReportUrl(
  orderId: string,
): Promise<{ signedUrl: string; signedUrlExpiresAt: string; orderCode: string }> {
  return api.get(`/lab-orders/${encodeURIComponent(orderId)}/report`)
}

export async function openLabReport(orderId: string): Promise<void> {
  const { signedUrl } = await fetchLabReportUrl(orderId)
  if (!signedUrl || !/^https?:\/\//.test(signedUrl)) throw new Error('Report link unavailable')
  const win = window.open(signedUrl, '_blank', 'noopener,noreferrer')
  if (!win) throw new Error('Report link unavailable')
}
