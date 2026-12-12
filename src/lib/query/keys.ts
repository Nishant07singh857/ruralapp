// Query-key factory: one place so invalidation never drifts from fetching.

export const queryKeys = {
  medicines: {
    all: ['medicines'] as const,
    list: (params: Record<string, unknown> = {}) => ['medicines', 'list', params] as const,
    search: (params: Record<string, unknown>) => ['medicines', 'search', params] as const,
    detail: (id: string) => ['medicines', 'detail', id] as const,
  },
  pharmacies: {
    all: ['pharmacies'] as const,
    list: (params: Record<string, unknown> = {}) => ['pharmacies', 'list', params] as const,
    detail: (id: string) => ['pharmacies', 'detail', id] as const,
  },
  doctors: {
    all: ['doctors'] as const,
    list: (params: Record<string, unknown> = {}) => ['doctors', 'list', params] as const,
    slots: (id: string) => ['doctors', 'slots', id] as const,
  },
  orders: {
    all: ['orders'] as const,
    list: () => ['orders', 'list'] as const,
    detail: (id: string) => ['orders', 'detail', id] as const,
  },
  medicineRequests: {
    all: ['medicine-requests'] as const,
    list: () => ['medicine-requests', 'list'] as const,
    detail: (id: string) => ['medicine-requests', 'detail', id] as const,
  },
  appointments: {
    all: ['appointments'] as const,
    list: () => ['appointments', 'list'] as const,
  },
  notifications: {
    all: ['notifications'] as const,
    list: () => ['notifications', 'list'] as const,
  },
  prescriptions: {
    all: ['prescriptions'] as const,
    list: () => ['prescriptions', 'list'] as const,
  },
  profile: () => ['profile'] as const,
  // Role-scoped lists (90-day partition F). The actor id is part of the key
  // so a shared device never serves one pharmacy/doctor/admin the cached
  // list of another after a logout/login.
  pharmacy: {
    all: ['pharmacy'] as const,
    orders: (pharmacyId: string) => ['pharmacy', pharmacyId, 'orders'] as const,
    inventory: (pharmacyId: string) => ['pharmacy', pharmacyId, 'inventory'] as const,
    requests: (pharmacyId: string) => ['pharmacy', pharmacyId, 'requests'] as const,
  },
  doctor: {
    all: ['doctor'] as const,
    appointments: () => ['doctor', 'appointments'] as const,
    prescriptions: () => ['doctor', 'prescriptions'] as const,
    patients: () => ['doctor', 'patients'] as const,
  },
  admin: {
    all: ['admin'] as const,
    stats: (days: number) => ['admin', 'stats', days] as const,
    unitEconomics: (days: number) => ['admin', 'unit-economics', days] as const,
    orders: () => ['admin', 'orders'] as const,
    pharmacies: () => ['admin', 'pharmacies'] as const,
    users: () => ['admin', 'users'] as const,
    supportTickets: (params: Record<string, unknown> = {}) =>
      ['admin', 'support-tickets', params] as const,
    auditLogs: () => ['admin', 'audit-logs'] as const,
    fraud: () => ['admin', 'fraud'] as const,
    coupons: () => ['admin', 'coupons'] as const,
    licences: (status?: string) => ['admin', 'licences', status ?? ''] as const,
  },
}
