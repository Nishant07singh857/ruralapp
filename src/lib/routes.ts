// Single source of truth for URL <-> view mapping (60-day product phase).
//
// The app historically routed by zustand state (`view` / `authView`) from a
// single page. Real App Router routes now exist for every view; this module
// is the contract between the two:
//
//   - `buildViewPath(view, params, role)` — where a state navigation goes.
//     `useAppStore.setView` pushes this URL (history.pushState, which Next
//     patches so `usePathname` updates), so every existing setView call site
//     (sidebar, topbar, in-view buttons) becomes a real, shareable,
//     back-button-friendly navigation without touching those components.
//   - `parseRoute(pathname)` — what a URL means. AppShell syncs the store
//     from the pathname on mount / back / forward, so deep links and
//     refresh land on the right view. The URL is the source of truth;
//     the store is a mirror the existing view components read.
//
// Every path returned here has a matching page under src/app/** that renders
// <AppShell /> (or a public server page). Keep the two in sync: adding a
// ViewKey means adding a row here AND a page file.

import type { AuthView, ViewKey } from '@/store/app-store'
import { roleHome } from '@/lib/role-home'

/** Canonical site origin for metadataBase / sitemap / robots / OG URLs. */
export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (raw) {
    try {
      return new URL(raw).origin
    } catch {
      // fall through to the safe default below
    }
  }
  // Fallback only — production must set NEXT_PUBLIC_SITE_URL. The domain is
  // the one already used by the legal contact addresses (legal@swasth.in).
  return 'https://swasth.in'
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export const PATIENT_ROLES = ['PATIENT', 'FAMILY_MEMBER'] as const
export const PHARMACY_ROLES = ['PHARMACY_ADMIN', 'PHARMACIST'] as const
export const ASHA_ROLES = ['ASHA_WORKER'] as const
export const DOCTOR_ROLES = ['DOCTOR'] as const
export const DELIVERY_ROLES = ['DELIVERY_PARTNER'] as const
export const LAB_ROLES = ['LAB_ADMIN', 'LAB_OPERATOR'] as const
export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'] as const // shell access only; APIs enforce per-route roles

/** Landing path for a signed-in role (also the role-mismatch redirect). */
export function homePathForRole(role: string | null | undefined): string {
  if (!role) return '/login'
  // "Role ke according khule": land directly in the role's work queue
  // (pharmacy requests, doctor appointments, lab orders, ...), see
  // src/lib/role-home.ts. Guard redirects use the same landing.
  return roleHome(role).path
}

// ---------------------------------------------------------------------------
// View -> path
// ---------------------------------------------------------------------------

/**
 * Canonical path template per view. `[id]` is filled from viewParams.id;
 * any remaining params become the query string (e.g. ?doctorId=, ?labId=,
 * ?medicineName=, ?couponCode=) so they survive refresh / sharing exactly
 * like the old in-memory viewParams did not.
 */
export const VIEW_PATHS: Record<ViewKey, string> = {
  // patient
  home: '/app',
  'find-medicine': '/app/medicines',
  'medicine-detail': '/app/medicines/[id]',
  pharmacies: '/app/pharmacies',
  prescriptions: '/app/prescriptions',
  'prescription-upload': '/app/prescriptions/upload',
  'prescription-ocr': '/app/prescriptions/ocr',
  'request-list': '/app/requests',
  'request-create': '/app/requests/new',
  'request-detail': '/app/requests/[id]',
  orders: '/app/orders',
  'order-detail': '/app/orders/[id]',
  cart: '/app/cart',
  checkout: '/app/checkout',
  family: '/app/family',
  records: '/app/records',
  doctors: '/app/doctors',
  appointments: '/app/appointments',
  'consult-room': '/app/appointments/[id]/consult',
  'book-appointment': '/app/appointments/book',
  labs: '/app/labs',
  'lab-booking': '/app/labs/book',
  // NOTE: 'lab-orders' is shared by patient and lab-admin (pre-existing
  // ViewKey collision). buildViewPath resolves it by role; this row is the
  // patient default.
  'lab-orders': '/app/lab-orders',
  reviews: '/app/reviews',
  support: '/app/support',
  consents: '/app/consents',
  abha: '/app/abha',
  insurance: '/app/insurance',
  'voice-order': '/app/voice-order',
  referrals: '/app/referrals',
  refills: '/app/refills',
  'care-plan': '/app/care-plan',
  profile: '/app/profile',
  settings: '/app/settings',
  // pharmacy
  'ph-dashboard': '/pharmacy',
  'ph-requests': '/pharmacy/requests',
  'ph-request-detail': '/pharmacy/requests/[id]',
  'ph-orders': '/pharmacy/orders',
  'ph-order-detail': '/pharmacy/orders/[id]',
  'ph-inventory': '/pharmacy/inventory',
  'ph-inventory-add': '/pharmacy/inventory/add',
  'ph-inventory-import': '/pharmacy/inventory/import',
  'ph-customers': '/pharmacy/customers',
  'ph-assisted': '/pharmacy/assisted',
  'ph-earnings': '/pharmacy/earnings',
  'ph-forecast': '/pharmacy/forecast',
  'ph-subscription': '/pharmacy/subscription',
  'ph-settings': '/pharmacy/settings',
  // doctor
  'doc-dashboard': '/doctor',
  'doc-clinic-setup': '/doctor/clinic',
  'doc-patients': '/doctor/patients',
  'doc-prescriptions': '/doctor/prescriptions',
  'doc-create-rx': '/doctor/prescriptions/new',
  'doc-appointments': '/doctor/appointments',
  'doc-consult-room': '/doctor/appointments/[id]/consult',
  'doc-subscription': '/doctor/subscription',
  'doc-settings': '/doctor/settings',
  // delivery
  'del-dashboard': '/delivery',
  'del-orders': '/delivery/orders',
  'del-order-detail': '/delivery/orders/[id]',
  'del-settings': '/delivery/settings',
  // lab (lab-orders ViewKey shared with patient; buildViewPath resolves by role)
  'lab-dashboard': '/lab',
  'lab-tests': '/lab/tests',
  'lab-settings': '/lab/settings',
  // asha panel (10 screens; mother/child id = memberId, householdId query)
  'asha-home': '/asha',
  'asha-village': '/asha/village',
  'asha-household': '/asha/households/[id]',
  'asha-mother': '/asha/mother/[id]',
  'asha-child': '/asha/child/[id]',
  'asha-visit': '/asha/visit',
  'asha-danger': '/asha/danger',
  'asha-referral-new': '/asha/referrals/new',
  'asha-referrals': '/asha/referrals',
  'asha-followup': '/asha/followup',
  'asha-settings': '/asha/settings',
  // admin
  'admin-dashboard': '/admin',
  'admin-users': '/admin/users',
  'admin-pharmacies': '/admin/pharmacies',
  'admin-medicines': '/admin/medicines',
  'admin-orders': '/admin/orders',
  'admin-audit': '/admin/audit',
  'admin-analytics': '/admin/analytics',
  'admin-support': '/admin/support',
  'admin-reviews': '/admin/reviews',
  'admin-fraud': '/admin/fraud',
  'admin-coupons': '/admin/coupons',
  'admin-settlements': '/admin/settlements',
  'admin-privacy': '/admin/privacy',
  'admin-verify': '/admin/verify',
  'admin-settings': '/admin/settings',
  // auth
  'pharmacy-register': '/pharmacy-register',
}

export const AUTH_PATHS: Record<AuthView, string> = {
  login: '/login',
  register: '/register',
  'partner-apply': '/partner-apply',
  forgot: '/forgot-password',
  reset: '/reset-password',
  'pharmacy-register': '/pharmacy-register',
}

/** Indexable public pages (also the sitemap census). */
export const PUBLIC_PATHS = ['/', '/medicines', '/medicines/all', '/pharmacies', '/doctors', '/labs', '/help', '/accessibility'] as const

/** Prefixes that require a session, with the roles allowed inside. */
const PROTECTED_PREFIXES: { prefix: string; roles: readonly string[] }[] = [
  { prefix: '/app', roles: PATIENT_ROLES },
  { prefix: '/pharmacy', roles: PHARMACY_ROLES },
  { prefix: '/asha', roles: ASHA_ROLES },
  { prefix: '/doctor', roles: DOCTOR_ROLES },
  { prefix: '/delivery', roles: DELIVERY_ROLES },
  { prefix: '/lab', roles: LAB_ROLES },
  { prefix: '/admin', roles: ADMIN_ROLES },
]

export function allowedRolesForPath(pathname: string): readonly string[] | null {
  // Assisted ordering purana kaam hai: pharmacy roles ke saath ASHA bhi
  // sirf isi ek screen tak ja sakti hai (apna panel /asha hai, poora
  // pharmacy shell nahi).
  if (pathname === '/pharmacy/assisted') return [...PHARMACY_ROLES, ...ASHA_ROLES]
  for (const { prefix, roles } of PROTECTED_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return roles
  }
  return null
}

export function isProtectedPath(pathname: string): boolean {
  return allowedRolesForPath(pathname) !== null
}

export function roleCanAccess(role: string | null | undefined, pathname: string): boolean {
  const roles = allowedRolesForPath(pathname)
  if (!roles) return true
  return !!role && roles.includes(role)
}

/**
 * Build the URL for a state navigation. Returns null for an unknown view
 * (dynamic callers cast strings to ViewKey) so the caller can keep the old
 * state-only behaviour instead of pushing a bogus URL.
 */
export function buildViewPath(
  view: ViewKey,
  params: Record<string, string> = {},
  role?: string | null,
): string | null {
  let template = VIEW_PATHS[view]
  if (!template) return null
  // Shared patient/lab ViewKey: lab admins land in their own shell.
  if (view === 'lab-orders' && role && (LAB_ROLES as readonly string[]).includes(role)) {
    template = '/lab/orders'
  }

  const rest: Record<string, string> = { ...params }
  let path = template
  if (template.includes('[id]')) {
    const id = rest.id?.trim()
    delete rest.id
    // Without an id there is nothing to deep-link; drop to the list route
    // (e.g. /app/orders) rather than pushing a literal "[id]".
    path = id ? template.replace('[id]', encodeURIComponent(id)) : template.replace(/\/\[id\]$/, '')
  }

  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value))
    }
  }
  const qs = query.toString()
  return qs ? `${path}?${qs}` : path
}

export function buildAuthPath(authView: AuthView): string {
  return AUTH_PATHS[authView] ?? '/login'
}

// ---------------------------------------------------------------------------
// Path -> view
// ---------------------------------------------------------------------------

export type ParsedRoute =
  | { kind: 'public' }
  | { kind: 'auth'; authView: AuthView }
  | { kind: 'app'; view: ViewKey; params: Record<string, string>; roles: readonly string[] }
  /** Under a protected prefix but not a known section (typo / stale link). */
  | { kind: 'unknown-protected'; roles: readonly string[] }

interface RoutePattern {
  /** Segments; ':id' captures one segment into params.id. */
  segments: string[]
  view: ViewKey
}

// Ordered specific-first: literal segments (new/book/upload/ocr/add/import)
// must win over ':id' captures at the same position.
const APP_PATTERNS: RoutePattern[] = [
  // patient
  { segments: ['app'], view: 'home' },
  { segments: ['app', 'profile'], view: 'profile' },
  { segments: ['app', 'medicines'], view: 'find-medicine' },
  { segments: ['app', 'medicines', ':id'], view: 'medicine-detail' },
  { segments: ['app', 'pharmacies'], view: 'pharmacies' },
  { segments: ['app', 'prescriptions'], view: 'prescriptions' },
  { segments: ['app', 'prescriptions', 'upload'], view: 'prescription-upload' },
  { segments: ['app', 'prescriptions', 'ocr'], view: 'prescription-ocr' },
  { segments: ['app', 'requests'], view: 'request-list' },
  { segments: ['app', 'requests', 'new'], view: 'request-create' },
  { segments: ['app', 'requests', ':id'], view: 'request-detail' },
  { segments: ['app', 'orders'], view: 'orders' },
  { segments: ['app', 'orders', ':id'], view: 'order-detail' },
  { segments: ['app', 'cart'], view: 'cart' },
  { segments: ['app', 'checkout'], view: 'checkout' },
  { segments: ['app', 'family'], view: 'family' },
  { segments: ['app', 'records'], view: 'records' },
  { segments: ['app', 'doctors'], view: 'doctors' },
  { segments: ['app', 'appointments'], view: 'appointments' },
  { segments: ['app', 'appointments', 'book'], view: 'book-appointment' },
  { segments: ['app', 'appointments', ':id', 'consult'], view: 'consult-room' },
  { segments: ['app', 'labs'], view: 'labs' },
  { segments: ['app', 'labs', 'book'], view: 'lab-booking' },
  { segments: ['app', 'lab-orders'], view: 'lab-orders' },
  { segments: ['app', 'lab-orders', ':id'], view: 'lab-orders' },
  { segments: ['app', 'reviews'], view: 'reviews' },
  { segments: ['app', 'support'], view: 'support' },
  { segments: ['app', 'consents'], view: 'consents' },
  { segments: ['app', 'abha'], view: 'abha' },
  { segments: ['app', 'insurance'], view: 'insurance' },
  { segments: ['app', 'voice-order'], view: 'voice-order' },
  { segments: ['app', 'referrals'], view: 'referrals' },
  { segments: ['app', 'refills'], view: 'refills' },
  { segments: ['app', 'care-plan'], view: 'care-plan' },
  { segments: ['app', 'settings'], view: 'settings' },
  // pharmacy
  { segments: ['pharmacy'], view: 'ph-dashboard' },
  { segments: ['pharmacy', 'requests'], view: 'ph-requests' },
  { segments: ['pharmacy', 'requests', ':id'], view: 'ph-request-detail' },
  { segments: ['pharmacy', 'orders'], view: 'ph-orders' },
  { segments: ['pharmacy', 'orders', ':id'], view: 'ph-order-detail' },
  { segments: ['pharmacy', 'inventory'], view: 'ph-inventory' },
  { segments: ['pharmacy', 'inventory', 'add'], view: 'ph-inventory-add' },
  { segments: ['pharmacy', 'inventory', 'import'], view: 'ph-inventory-import' },
  { segments: ['pharmacy', 'customers'], view: 'ph-customers' },
  { segments: ['pharmacy', 'assisted'], view: 'ph-assisted' },
  { segments: ['pharmacy', 'earnings'], view: 'ph-earnings' },
  { segments: ['pharmacy', 'forecast'], view: 'ph-forecast' },
  { segments: ['pharmacy', 'subscription'], view: 'ph-subscription' },
  { segments: ['pharmacy', 'settings'], view: 'ph-settings' },
  // doctor
  { segments: ['doctor'], view: 'doc-dashboard' },
  { segments: ['doctor', 'clinic'], view: 'doc-clinic-setup' },
  { segments: ['doctor', 'patients'], view: 'doc-patients' },
  { segments: ['doctor', 'prescriptions'], view: 'doc-prescriptions' },
  { segments: ['doctor', 'prescriptions', 'new'], view: 'doc-create-rx' },
  { segments: ['doctor', 'appointments'], view: 'doc-appointments' },
  { segments: ['doctor', 'appointments', ':id', 'consult'], view: 'doc-consult-room' },
  { segments: ['doctor', 'subscription'], view: 'doc-subscription' },
  { segments: ['doctor', 'settings'], view: 'doc-settings' },
  // delivery
  { segments: ['delivery'], view: 'del-dashboard' },
  { segments: ['delivery', 'orders'], view: 'del-orders' },
  { segments: ['delivery', 'orders', ':id'], view: 'del-order-detail' },
  { segments: ['delivery', 'settings'], view: 'del-settings' },
  // lab
  { segments: ['lab'], view: 'lab-dashboard' },
  { segments: ['lab', 'orders'], view: 'lab-orders' },
  { segments: ['lab', 'tests'], view: 'lab-tests' },
  { segments: ['lab', 'settings'], view: 'lab-settings' },
  // asha panel (referrals/new literal must win over nothing — no :id here)
  { segments: ['asha'], view: 'asha-home' },
  { segments: ['asha', 'village'], view: 'asha-village' },
  { segments: ['asha', 'households', ':id'], view: 'asha-household' },
  { segments: ['asha', 'mother', ':id'], view: 'asha-mother' },
  { segments: ['asha', 'child', ':id'], view: 'asha-child' },
  { segments: ['asha', 'visit'], view: 'asha-visit' },
  { segments: ['asha', 'danger'], view: 'asha-danger' },
  { segments: ['asha', 'referrals', 'new'], view: 'asha-referral-new' },
  { segments: ['asha', 'referrals'], view: 'asha-referrals' },
  { segments: ['asha', 'followup'], view: 'asha-followup' },
  { segments: ['asha', 'settings'], view: 'asha-settings' },
  // admin
  { segments: ['admin'], view: 'admin-dashboard' },
  { segments: ['admin', 'users'], view: 'admin-users' },
  { segments: ['admin', 'pharmacies'], view: 'admin-pharmacies' },
  { segments: ['admin', 'medicines'], view: 'admin-medicines' },
  { segments: ['admin', 'orders'], view: 'admin-orders' },
  { segments: ['admin', 'audit'], view: 'admin-audit' },
  { segments: ['admin', 'analytics'], view: 'admin-analytics' },
  { segments: ['admin', 'support'], view: 'admin-support' },
  { segments: ['admin', 'reviews'], view: 'admin-reviews' },
  { segments: ['admin', 'fraud'], view: 'admin-fraud' },
  { segments: ['admin', 'coupons'], view: 'admin-coupons' },
  { segments: ['admin', 'settlements'], view: 'admin-settlements' },
  { segments: ['admin', 'privacy'], view: 'admin-privacy' },
  { segments: ['admin', 'verify'], view: 'admin-verify' },
  { segments: ['admin', 'settings'], view: 'admin-settings' },
]

const AUTH_BY_PATH: Record<string, AuthView> = {
  '/login': 'login',
  '/register': 'register',
  '/partner-apply': 'partner-apply',
  '/forgot-password': 'forgot',
  '/reset-password': 'reset',
  '/pharmacy-register': 'pharmacy-register',
}

function normalizePathname(pathname: string): string {
  if (!pathname) return '/'
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return clean || '/'
}

/**
 * Parse a pathname (+ optional query string) into what the shell should
 * show. Query params are merged into viewParams so existing components
 * reading `viewParams.doctorId` etc. work unchanged on deep links.
 */
export function parseRoute(pathname: string, search = ''): ParsedRoute {
  const path = normalizePathname(pathname)

  const authView = AUTH_BY_PATH[path]
  if (authView) return { kind: 'auth', authView }

  const roles = allowedRolesForPath(path)
  if (!roles) return { kind: 'public' }

  const segments = path.split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  })

  for (const pattern of APP_PATTERNS) {
    if (pattern.segments.length !== segments.length) continue
    const params: Record<string, string> = {}
    let matched = true
    for (let i = 0; i < pattern.segments.length; i++) {
      const expected = pattern.segments[i]
      if (expected === ':id') {
        params.id = segments[i]
      } else if (expected !== segments[i]) {
        matched = false
        break
      }
    }
    if (!matched) continue
    // Query params fill in the rest (path capture wins over ?id=).
    const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
    query.forEach((value, key) => {
      if (!(key in params) && value !== '') params[key] = value
    })
    return { kind: 'app', view: pattern.view, params, roles }
  }

  return { kind: 'unknown-protected', roles }
}

/**
 * Validate a post-login `?next=` target: internal, protected, and allowed
 * for the role that just signed in. Anything else falls back to the role
 * home — never an open redirect.
 */
export function safeNextPath(next: string | null | undefined, role: string): string {
  const fallback = homePathForRole(role)
  if (!next) return fallback
  let url: URL
  try {
    url = new URL(next, 'https://internal.invalid')
  } catch {
    return fallback
  }
  if (url.origin !== 'https://internal.invalid') return fallback
  const target = `${url.pathname}${url.search}`
  if (!isProtectedPath(url.pathname)) return fallback
  if (!roleCanAccess(role, url.pathname)) return fallback
  if (parseRoute(url.pathname).kind !== 'app') return fallback
  return target
}
