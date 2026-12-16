'use client'

// Patient/core-flow React Query hooks. Each hook passes React Query's
// AbortSignal through to fetch (via src/lib/api-client) so superseded
// requests are actually cancelled on slow links, not just ignored.
// Response shapes are exactly what the API returns today ({ items }, ...);
// callers pass their own row type as the generic.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api-client'
import { queryKeys } from './keys'
import { useAppStore } from '@/store/app-store'

/** Current user id for user-scoped PHI keys (HIGH 25); '' when signed out. */
function useUserId(): string {
  return useAppStore((st) => st.session?.userId ?? '')
}

const LIST_STALE = 30_000 // orders/appointments/requests/notifications move fast
const CATALOG_STALE = 5 * 60_000 // medicines/pharmacies/doctors/profile

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

// ---- medicines ----
export function useMedicines<T = any>(params: { limit?: number; q?: string; category?: string } = {}) {
  return useQuery({
    queryKey: queryKeys.medicines.list(params),
    queryFn: ({ signal }) => api.get<T>(`/medicines${qs(params)}`, { signal }),
    staleTime: CATALOG_STALE,
  })
}

export interface MedicineSearchParams {
  query: string
  lat?: number
  lng?: number
  pincode?: string
  radiusKm?: number
  prescriptionRequired?: boolean
  sortBy?: string
}

export function useMedicineSearch<T = any>(params: MedicineSearchParams) {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.medicines.search(userId, { ...params }),
    queryFn: ({ signal }) => api.post<T>('/medicines/search', params, { signal }),
    enabled: params.query.trim().length > 0,
    staleTime: CATALOG_STALE,
  })
}

// ---- pharmacies / doctors ----
export function usePharmacies<T = any>(
  params: { verifiedOnly?: boolean; lat?: number; lng?: number; radiusKm?: number } = {},
) {
  return useQuery({
    queryKey: queryKeys.pharmacies.list(params),
    queryFn: ({ signal }) => api.get<T>(`/pharmacies${qs(params)}`, { signal }),
    staleTime: CATALOG_STALE,
  })
}

export function usePharmacy<T = any>(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.pharmacies.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<T>(`/pharmacies/${id}`, { signal }),
    enabled: !!id,
    staleTime: CATALOG_STALE,
  })
}

export function useDoctors<T = any>(params: { specialty?: string } = {}) {
  return useQuery({
    queryKey: queryKeys.doctors.list(params),
    queryFn: ({ signal }) => api.get<T>(`/doctors${qs(params)}`, { signal }),
    staleTime: CATALOG_STALE,
  })
}

export function useDoctorSlots<T = any>(doctorId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.doctors.slots(doctorId ?? ''),
    queryFn: ({ signal }) => api.get<T>(`/doctors/${doctorId}/slots`, { signal }),
    enabled: !!doctorId,
    staleTime: LIST_STALE,
  })
}

// ---- orders ----
export function useOrders<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.orders.list(userId),
    queryFn: ({ signal }) => api.get<T>('/orders', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useOrder<T = any>(id: string | null | undefined) {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.orders.detail(userId, id ?? ''),
    queryFn: ({ signal }) => api.get<T>(`/orders/${id}`, { signal }),
    enabled: !!id && !!userId,
    staleTime: LIST_STALE,
  })
}

export function useCreateOrder<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<T>('/orders/create', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
  })
}

// ---- medicine requests ----
export function useMedicineRequests<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.medicineRequests.list(userId),
    queryFn: ({ signal }) => api.get<T>('/medicine-requests', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useMedicineRequest<T = any>(id: string | null | undefined) {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.medicineRequests.detail(userId, id ?? ''),
    queryFn: ({ signal }) => api.get<T>(`/medicine-requests/${id}`, { signal }),
    enabled: !!id && !!userId,
    staleTime: LIST_STALE,
  })
}

export function useCreateMedicineRequest<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<T>('/medicine-requests', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.medicineRequests.all }),
  })
}

// ---- appointments / notifications / prescriptions / profile ----
export function useAppointments<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.appointments.list(userId),
    queryFn: ({ signal }) => api.get<T>('/appointments', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useCancelAppointment<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & Record<string, unknown>) =>
      api.post<T>(`/appointments/${id}/cancel`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all }),
  })
}

export function useNotifications<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.notifications.list(userId),
    queryFn: ({ signal }) => api.get<T>('/notifications', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function usePrescriptions<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.prescriptions.list(userId),
    queryFn: ({ signal }) => api.get<T>('/prescriptions', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useCancelOrder<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & Record<string, unknown>) =>
      api.post<T>(`/orders/${id}/status`, { status: 'CANCELLED', ...body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
  })
}

export function useCreateReview<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<T>('/reviews', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reviews'] }),
  })
}

export function useReviews<T = any>(targetType: string, targetId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['reviews', targetType, targetId ?? ''] as const,
    queryFn: ({ signal }) =>
      api.get<T>(`/reviews?targetType=${encodeURIComponent(targetType)}&targetId=${encodeURIComponent(targetId ?? '')}`, { signal }),
    enabled: enabled && !!targetId,
    staleTime: LIST_STALE,
  })
}

export function useProfile<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.profile(userId),
    queryFn: ({ signal }) => api.get<T>('/profile', { signal }),
    enabled: !!userId,
    staleTime: CATALOG_STALE,
  })
}

// ---- pharmacy core lists (90-day partition F) ----
// Server scopes /orders and /medicine-requests by session role; the
// pharmacyId in the key only prevents cross-account cache bleed.
export function usePharmacyOrders<T = any>(pharmacyId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.pharmacy.orders(pharmacyId ?? ''),
    queryFn: ({ signal }) => api.get<T>('/orders', { signal }),
    enabled: !!pharmacyId,
    staleTime: LIST_STALE,
  })
}

export function usePharmacyInventory<T = any>(pharmacyId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.pharmacy.inventory(pharmacyId ?? ''),
    queryFn: ({ signal }) => api.get<T>(`/pharmacies/${pharmacyId}/inventory`, { signal }),
    enabled: !!pharmacyId,
    staleTime: LIST_STALE,
  })
}

export function usePharmacyRequests<T = any>(pharmacyId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.pharmacy.requests(pharmacyId ?? ''),
    queryFn: ({ signal }) => api.get<T>('/medicine-requests', { signal }),
    enabled: !!pharmacyId,
    staleTime: LIST_STALE,
  })
}

export function useUpdateOrderStatus<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & Record<string, unknown>) =>
      api.post<T>(`/orders/${id}/status`, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.pharmacy.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.all })
    },
  })
}

export function useAdjustInventory<T = any>(pharmacyId: string | null | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch<T>(`/pharmacies/${pharmacyId}/inventory`, body),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.pharmacy.inventory(pharmacyId ?? ''),
      }),
  })
}

// ---- doctor core lists ----
export function useDoctorAppointments<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.doctor.appointments(userId),
    queryFn: ({ signal }) => api.get<T>('/appointments', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useDoctorPrescriptions<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.doctor.prescriptions(userId),
    queryFn: ({ signal }) => api.get<T>('/prescriptions', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useUpdateAppointmentStatus<T = any>() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & Record<string, unknown>) =>
      api.patch<T>(`/appointments/${id}`, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.doctor.all })
    },
  })
}

// ---- admin core lists ----
export function useAdminStats<T = any>(days = 30) {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.admin.stats(userId, days),
    queryFn: ({ signal }) => api.get<T>(`/admin/stats?days=${days}`, { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useAdminUnitEconomics<T = any>(days = 30) {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.admin.unitEconomics(userId, days),
    queryFn: ({ signal }) => api.get<T>(`/admin/unit-economics?days=${days}`, { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useAdminOrders<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.admin.orders(userId),
    queryFn: ({ signal }) => api.get<T>('/orders', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useAdminPharmacies<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.admin.pharmacies(userId),
    queryFn: ({ signal }) => api.get<T>('/admin/pharmacies', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}

export function useAdminUsers<T = any>() {
  const userId = useUserId()
  return useQuery({
    queryKey: queryKeys.admin.users(userId),
    queryFn: ({ signal }) => api.get<T>('/admin/users', { signal }),
    enabled: !!userId,
    staleTime: LIST_STALE,
  })
}
