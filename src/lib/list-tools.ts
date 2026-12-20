/**
 * List tools shared by work panels: search/filter/sort over loaded
 * data, labelled counts for bar charts, and keyboard-shortcut nav.
 * One premium density for everyone — no Simple/Pro mode switch.
 */
export type ListSort = 'newest' | 'oldest' | 'name'


export interface ListFilterOptions<T> {
  query?: string
  status?: string
  sort?: ListSort
  /** Free-text haystack for the search box. */
  text: (item: T) => string
  statusOf?: (item: T) => string | null | undefined
  dateOf?: (item: T) => string | number | null | undefined
  nameOf?: (item: T) => string
}

/** Search + status filter + sort over data a panel already loaded. */
export function applyListFilter<T>(items: readonly T[], opts: ListFilterOptions<T>): T[] {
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
export const NAV_SHORTCUTS: Record<string, Record<string, string>> = {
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

export function navShortcutTarget(role: string | null | undefined, key: string): string | null {
  if (!role) return null
  return NAV_SHORTCUTS[role]?.[key.toLowerCase()] ?? null
}
