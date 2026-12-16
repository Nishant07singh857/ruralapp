// Query-key factory: one place so invalidation never drifts from fetching.
//
// HIGH 25 (shared-device PHI bleed): every per-user/PHI key embeds the
// userId, so even if the cache is not cleared, one user's orders /
// prescriptions / profile can never be served to the next user. Public
// catalogue keys (medicines/pharmacies/doctors/reviews) stay unscoped;
// medicine SEARCH is scoped because its params carry location. The cache
// is additionally cleared on logout/user switch (client.ts).

export const queryKeys = {
  medicines: {
    all: ['medicines'] as const,
    list: (params: Record<string, unknown> = {}) => ['medicines', 'list', params] as const,
    search: (userId: string, params: Record<string, unknown>) =>
      ['medicines', 'search', userId, params] as const,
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
    list: (userId: string) => ['orders', userId, 'list'] as const,
    detail: (userId: string, id: string) => ['orders', userId, 'detail', id] as const,
  },
  medicineRequests: {
    all: ['medicine-requests'] as const,
    list: (userId: string) => ['medicine-requests', userId, 'list'] as const,
    detail: (userId: string, id: string) => ['medicine-requests', userId, 'detail', id] as const,
  },
  appointments: {
    all: ['appointments'] as const,
    list: (userId: string) => ['appointments', userId, 'list'] as const,
  },
  notifications: {
    all: ['notifications'] as const,
    list: (userId: string) => ['notifications', userId, 'list'] as const,
  },
  prescriptions: {
    all: ['prescriptions'] as const,
    list: (userId: string) => ['prescriptions', userId, 'list'] as const,
  },
  profile: (userId: string) => ['profile', userId] as const,
  // Role-scoped lists: pharmacyId in the key prevents cross-account bleed.
  pharmacy: {
    all: ['pharmacy'] as const,
    orders: (pharmacyId: string) => ['pharmacy', pharmacyId, 'orders'] as const,
    inventory: (pharmacyId: string) => ['pharmacy', pharmacyId, 'inventory'] as const,
    requests: (pharmacyId: string) => ['pharmacy', pharmacyId, 'requests'] as const,
  },
  doctor: {
    all: ['doctor'] as const,
    appointments: (userId: string) => ['doctor', userId, 'appointments'] as const,
    prescriptions: (userId: string) => ['doctor', userId, 'prescriptions'] as const,
    patients: (userId: string) => ['doctor', userId, 'patients'] as const,
  },
  admin: {
    all: ['admin'] as const,
    stats: (userId: string, days: number) => ['admin', userId, 'stats', days] as const,
    unitEconomics: (userId: string, days: number) =>
      ['admin', userId, 'unit-economics', days] as const,
    orders: (userId: string) => ['admin', userId, 'orders'] as const,
    pharmacies: (userId: string) => ['admin', userId, 'pharmacies'] as const,
    users: (userId: string) => ['admin', userId, 'users'] as const,
    supportTickets: (userId: string, params: Record<string, unknown> = {}) =>
      ['admin', userId, 'support-tickets', params] as const,
    auditLogs: (userId: string) => ['admin', userId, 'audit-logs'] as const,
    fraud: (userId: string) => ['admin', userId, 'fraud'] as const,
    coupons: (userId: string) => ['admin', userId, 'coupons'] as const,
    licences: (userId: string, status?: string) =>
      ['admin', userId, 'licences', status ?? ''] as const,
  },
}
