/**
 * Simple vs Pro UI mode (papa, 2026-12-12).
 *
 * Simple = zero-learning default for patients/family: 56px targets, big
 * text, one job per screen. Pro = skilled-user density for partner/admin
 * panels (and any patient who opts in): dense lists, search/filter/sort,
 * charts, keyboard shortcuts, smaller (40px floor) targets.
 *
 * Pure logic only — persistence/DOM live in
 * components/app/common/pro-mode.tsx so this stays unit-testable.
 */
export type UiMode = 'simple' | 'pro'
export type ProSort = 'newest' | 'oldest' | 'name'

const SIMPLE_ROLES = new Set(['PATIENT', 'FAMILY_MEMBER'])

/** Partner/admin panels are Pro-capable by default; patients start Simple. */
export function defaultModeForRole(role: string | null | undefined): UiMode {
  if (!role) return 'simple'
  return SIMPLE_ROLES.has(role) ? 'simple' : 'pro'
}

export function parseUiMode(raw: string | null | undefined): UiMode | null {
  return raw === 'simple' || raw === 'pro' ? raw : null
}

/** Persisted per user on this device; guests share the device bucket. */
export function uiModeStorageKey(userId: string | null | undefined): string {
  return `swasth-ui-mode:${userId || 'device'}`
}

export interface ProFilterOptions<T> {
  query?: string
  status?: string
  sort?: ProSort
  /** Free-text haystack for the search box. */
  text: (item: T) => string
  statusOf?: (item: T) => string | null | undefined
  dateOf?: (item: T) => string | number | null | undefined
  nameOf?: (item: T) => string
}

/** Search + status filter + sort over data a panel already loaded. */
export function applyProFilter<T>(items: readonly T[], opts: ProFilterOptions<T>): T[] {
  const q = (opts.query ?? '').trim().toLowerCase()
  let out = items.filter((item) => {
    if (opts.status && opts.status !== 'all' && opts.statusOf?.(item) !== opts.status) return false
    if (q && !opts.text(item).toLowerCase().includes(q)) return false
    return true
  })
  const sort = opts.sort ?? 'newest'
  if (sort === 'name' && opts.nameOf) {
    out = [...out].sort((a, b) => opts.nameOf!(a).localeCompare(opts.nameOf!(b)))
  } else if (opts.dateOf) {
    const ts = (item: T) => {
      const v = opts.dateOf!(item)
      const n = typeof v === 'number' ? v : v ? Date.parse(v) : NaN
      return Number.isNaN(n) ? 0 : n
    }
    out = [...out].sort((a, b) => (sort === 'oldest' ? ts(a) - ts(b) : ts(b) - ts(a)))
  }
  return out
}

/** Distinct statuses present in the loaded data, for the filter select. */
export function statusOptions<T>(items: readonly T[], statusOf: (item: T) => string | null | undefined): string[] {
  return [...new Set(items.map(statusOf).filter((s): s is string => !!s))].sort()
}

/** Labelled counts for Pro bar charts — never colour alone. */
export function countBy<T>(items: readonly T[], keyOf: (item: T) => string | null | undefined): { label: string; value: number }[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    const k = keyOf(item)
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
}

/**
 * `g` then key navigation, per role. Keys stay mnemonic across panels:
 * h home/dashboard, o orders, r requests, i inventory, a appointments,
 * p patients/people, u users, l labs, t tests, s support/settlements.
 */
export const PRO_NAV: Record<string, Record<string, string>> = {
  PATIENT: { h: 'home', o: 'orders', a: 'appointments', d: 'doctors', l: 'labs' },
  FAMILY_MEMBER: { h: 'home', o: 'orders', a: 'appointments' },
  PHARMACY_ADMIN: { h: 'ph-dashboard', r: 'ph-requests', o: 'ph-orders', i: 'ph-inventory', e: 'ph-earnings' },
  PHARMACIST: { h: 'ph-dashboard', r: 'ph-requests', o: 'ph-orders', i: 'ph-inventory' },
  DOCTOR: { h: 'doc-dashboard', a: 'doc-appointments', p: 'doc-patients', r: 'doc-prescriptions' },
  LAB_ADMIN: { h: 'lab-dashboard', o: 'lab-orders', t: 'lab-tests' },
  LAB_OPERATOR: { h: 'lab-dashboard', o: 'lab-orders', t: 'lab-tests' },
  DELIVERY_PARTNER: { h: 'del-dashboard' },
  ADMIN: { h: 'admin-dashboard', u: 'admin-users', o: 'admin-orders', a: 'admin-analytics', s: 'admin-support' },
  SUPER_ADMIN: { h: 'admin-dashboard', u: 'admin-users', o: 'admin-orders', a: 'admin-analytics', s: 'admin-support' },
  SUPPORT_AGENT: { h: 'admin-dashboard', s: 'admin-support' },
}

export function proNavTarget(role: string | null | undefined, key: string): string | null {
  if (!role) return null
  return PRO_NAV[role]?.[key.toLowerCase()] ?? null
}
