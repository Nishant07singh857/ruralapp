// Role-home landing resolver (universal login, papa: "role ke according
// khule"). Pure + client-safe: no DB, no crypto, no store import (the store
// imports this). One identity may hold many roles; after login the app
// opens DIRECTLY into the active role's home — never a confusing menu.
// Multi-role: the last-used role is remembered (localStorage here for the
// instant client landing + a server record written by /auth/switch-role so
// a new device lands the same way) and a one-tap switcher changes it.

export const ALL_ROLES = [
  'PATIENT', 'FAMILY_MEMBER', 'PHARMACY_ADMIN', 'PHARMACIST', 'ASHA_WORKER',
  'DOCTOR', 'LAB_ADMIN', 'LAB_OPERATOR', 'DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT',
] as const
export type AppRole = (typeof ALL_ROLES)[number]

export function isAppRole(role: unknown): role is AppRole {
  return typeof role === 'string' && (ALL_ROLES as readonly string[]).includes(role)
}

export interface RoleHome {
  role: AppRole
  /** Canonical landing path — opens straight into this role's work queue. */
  path: string
  /** Store ViewKey for the landing screen. */
  view: string
  labelEn: string
  labelHi: string
  /** Short spoken guidance on landing (voice, user's language). */
  voiceEn: string
  voiceHi: string
}

// Papa's mapping: patient→mic home, pharmacy→incoming requests,
// doctor→appointments/consult queue, lab→sample/report queue,
// delivery→assigned deliveries, admin→ops dashboard.
export const ROLE_HOMES: Record<AppRole, RoleHome> = {
  PATIENT: { role: 'PATIENT', path: '/app', view: 'home', labelEn: 'Patient', labelHi: 'मरीज़', voiceEn: 'Welcome. Tap the mic and speak, or choose what you need.', voiceHi: 'स्वागत है। माइक दबाकर बोलिए, या अपनी ज़रूरत चुनिए।' },
  FAMILY_MEMBER: { role: 'FAMILY_MEMBER', path: '/app', view: 'home', labelEn: 'Family', labelHi: 'परिवार', voiceEn: 'Welcome. Tap the mic and speak, or choose what you need.', voiceHi: 'स्वागत है। माइक दबाकर बोलिए, या अपनी ज़रूरत चुनिए।' },
  PHARMACY_ADMIN: { role: 'PHARMACY_ADMIN', path: '/pharmacy/requests', view: 'ph-requests', labelEn: 'Pharmacy', labelHi: 'दवा दुकान', voiceEn: 'Pharmacy open. New medicine requests are here.', voiceHi: 'दवा दुकान खुल गई। नई दवा की माँग यहाँ है।' },
  PHARMACIST: { role: 'PHARMACIST', path: '/pharmacy/requests', view: 'ph-requests', labelEn: 'Pharmacist', labelHi: 'फार्मासिस्ट', voiceEn: 'Pharmacy open. New medicine requests are here.', voiceHi: 'दवा दुकान खुल गई। नई दवा की माँग यहाँ है।' },
  ASHA_WORKER: { role: 'ASHA_WORKER', path: '/pharmacy/assisted', view: 'ph-assisted', labelEn: 'ASHA helper', labelHi: 'आशा कार्यकर्ता', voiceEn: 'Helper screen open. Help a patient order medicine here.', voiceHi: 'सहायता स्क्रीन खुल गई। यहाँ मरीज़ की दवा में मदद करें।' },
  DOCTOR: { role: 'DOCTOR', path: '/doctor/appointments', view: 'doc-appointments', labelEn: 'Doctor', labelHi: 'डॉक्टर', voiceEn: 'Doctor screen open. Your appointments and consult queue are here.', voiceHi: 'डॉक्टर स्क्रीन खुल गई। आपकी अपॉइंटमेंट और परामर्श कतार यहाँ है।' },
  LAB_ADMIN: { role: 'LAB_ADMIN', path: '/lab/orders', view: 'lab-orders', labelEn: 'Lab', labelHi: 'लैब', voiceEn: 'Lab open. Sample and report queue is here.', voiceHi: 'लैब खुल गई। नमूना और रिपोर्ट कतार यहाँ है।' },
  LAB_OPERATOR: { role: 'LAB_OPERATOR', path: '/lab/orders', view: 'lab-orders', labelEn: 'Lab', labelHi: 'लैब', voiceEn: 'Lab open. Sample and report queue is here.', voiceHi: 'लैब खुल गई। नमूना और रिपोर्ट कतार यहाँ है।' },
  DELIVERY_PARTNER: { role: 'DELIVERY_PARTNER', path: '/delivery', view: 'del-dashboard', labelEn: 'Delivery', labelHi: 'डिलीवरी', voiceEn: 'Delivery open. Your assigned deliveries are here.', voiceHi: 'डिलीवरी खुल गई। आपकी सौंपी गई डिलीवरी यहाँ है।' },
  ADMIN: { role: 'ADMIN', path: '/admin', view: 'admin-dashboard', labelEn: 'Admin', labelHi: 'एडमिन', voiceEn: 'Admin dashboard open.', voiceHi: 'एडमिन डैशबोर्ड खुल गया।' },
  SUPER_ADMIN: { role: 'SUPER_ADMIN', path: '/admin', view: 'admin-dashboard', labelEn: 'Super admin', labelHi: 'सुपर एडमिन', voiceEn: 'Admin dashboard open.', voiceHi: 'एडमिन डैशबोर्ड खुल गया।' },
  SUPPORT_AGENT: { role: 'SUPPORT_AGENT', path: '/admin/support', view: 'admin-support', labelEn: 'Support', labelHi: 'सहायता', voiceEn: 'Support queue open.', voiceHi: 'सहायता कतार खुल गई।' },
}

export function roleHome(role: string | null | undefined): RoleHome {
  return isAppRole(role) ? ROLE_HOMES[role] : ROLE_HOMES.PATIENT
}

export function roleLabel(role: string, lang: string): string {
  const home = roleHome(role)
  return lang === 'en' ? home.labelEn : home.labelHi
}

export function roleVoiceLine(role: string, lang: string): string {
  const home = roleHome(role)
  return lang === 'en' ? home.voiceEn : home.voiceHi
}

/** Dedupe + keep only known roles; primary role always first if present. */
export function normalizeRoles(roles: readonly (string | null | undefined)[], primary?: string | null): AppRole[] {
  const out: AppRole[] = []
  const push = (r: string | null | undefined) => {
    if (isAppRole(r) && !out.includes(r)) out.push(r)
  }
  push(primary)
  for (const r of roles) push(r)
  return out
}

export interface LandingInput {
  /** Roles the SERVER says this identity holds (never client-invented). */
  roles: readonly string[]
  /** Active role claim from the server-issued session, if any. */
  activeRole?: string | null
  /** Remembered last-used role (localStorage / server record). */
  lastRole?: string | null
  /** Legacy primary role (User.role). */
  primaryRole?: string | null
}

export interface Landing extends RoleHome {
  roles: AppRole[]
  /** True when the remembered/active role was honoured over the primary. */
  remembered: boolean
}

/**
 * Pick where login lands. Precedence: server active role (still held) >
 * remembered last-used role (still held) > primary role > first held role >
 * patient home. A remembered role the identity no longer holds is IGNORED
 * (revoked role must never land, and never grant access).
 */
export function resolveLanding(input: LandingInput): Landing {
  const roles = normalizeRoles(input.roles, input.primaryRole)
  const held = (r: string | null | undefined): AppRole | null =>
    isAppRole(r) && roles.includes(r) ? r : null
  const active = held(input.activeRole)
  const last = held(input.lastRole)
  const primary = held(input.primaryRole)
  const chosen = active ?? last ?? primary ?? roles[0] ?? 'PATIENT'
  return {
    ...ROLE_HOMES[chosen],
    roles: roles.length ? roles : ['PATIENT'],
    remembered: Boolean((active || last) && chosen !== primary),
  }
}

/** Authorization decision for a role switch (pure; server re-checks in DB). */
export function canSwitchToRole(heldRoles: readonly string[], target: unknown): { ok: true; role: AppRole } | { ok: false; code: string } {
  if (!isAppRole(target)) return { ok: false, code: 'UNKNOWN_ROLE' }
  if (!normalizeRoles(heldRoles).includes(target)) return { ok: false, code: 'ROLE_NOT_HELD' }
  return { ok: true, role: target }
}

// --- Last-used role persistence (client) ----------------------------------
// Keyed per user so a shared family phone never lands the next person in
// someone else's role. This is a LANDING HINT only: the server re-verifies
// the role on switch/refresh and the JWT claim is what authorizes.

export const LAST_ROLE_KEY_PREFIX = 'swasth-last-role:'

export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function rememberLastRole(userId: string, role: string, storage: KeyValueStorage | null = defaultStorage()): void {
  if (!storage || !userId || !isAppRole(role)) return
  try { storage.setItem(LAST_ROLE_KEY_PREFIX + userId, role) } catch { /* private mode */ }
}

export function recallLastRole(userId: string, storage: KeyValueStorage | null = defaultStorage()): AppRole | null {
  if (!storage || !userId) return null
  try {
    const v = storage.getItem(LAST_ROLE_KEY_PREFIX + userId)
    return isAppRole(v) ? v : null
  } catch {
    return null
  }
}

export function forgetLastRole(userId: string, storage: KeyValueStorage | null = defaultStorage()): void {
  if (!storage || !userId) return
  try { storage.removeItem(LAST_ROLE_KEY_PREFIX + userId) } catch { /* ignore */ }
}
