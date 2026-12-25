'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { MockSession } from '@/lib/session'
import { buildAuthPath, buildViewPath, homePathForRole, safeNextPath } from '@/lib/routes'
import { rememberLastRole, roleHome } from '@/lib/role-home'
import { clearQueryCache } from '@/lib/query/client'

import type { I18nLang } from '@/lib/i18n/registry'
import { firstVisitLang, isEnabledLang, LANG_CHOSEN_KEY, writeLangCookie } from '@/lib/i18n'

export type Lang = I18nLang

export type AuthView = 'login' | 'register' | 'partner-apply' | 'forgot' | 'reset' | 'pharmacy-register'

export type ViewKey =
  // patient
  | 'home' | 'find-medicine' | 'pharmacies' | 'prescriptions' | 'orders' | 'family' | 'records' | 'cart' | 'checkout' | 'request-create' | 'request-list' | 'request-detail' | 'medicine-detail' | 'order-detail' | 'prescription-upload' | 'doctors' | 'labs' | 'lab-booking' | 'lab-orders' | 'appointments' | 'book-appointment' | 'consult-room' | 'reviews' | 'support' | 'consents' | 'prescription-ocr' | 'voice-order' | 'referrals' | 'refills' | 'care-plan' | 'profile' | 'abha' | 'insurance'
  // pharmacy
  | 'ph-dashboard' | 'ph-requests' | 'ph-orders' | 'ph-inventory' | 'ph-inventory-add' | 'ph-inventory-import' | 'ph-customers' | 'ph-assisted' | 'ph-earnings' | 'ph-order-detail' | 'ph-request-detail' | 'ph-forecast' | 'ph-subscription' | 'ph-settings'
  // doctor
  | 'settings' | 'doc-settings' | 'lab-settings' | 'del-settings' | 'asha-settings' | 'admin-settings'
  | 'doc-dashboard' | 'doc-clinic-setup' | 'doc-patients' | 'doc-prescriptions' | 'doc-create-rx' | 'doc-appointments' | 'doc-consult-room' | 'doc-subscription'
  // delivery partner
  | 'del-dashboard' | 'del-orders' | 'del-order-detail'
  // admin
  | 'admin-dashboard' | 'admin-users' | 'admin-pharmacies' | 'admin-medicines' | 'admin-orders' | 'admin-audit' | 'admin-analytics' | 'admin-support' | 'admin-reviews' | 'admin-fraud' | 'admin-coupons' | 'admin-settlements' | 'admin-privacy' | 'admin-verify'
  // lab
  | 'lab-dashboard' | 'lab-orders' | 'lab-tests'
  // asha panel (10 screens, plan §2)
  | 'asha-home' | 'asha-village' | 'asha-household' | 'asha-mother' | 'asha-child' | 'asha-visit' | 'asha-danger' | 'asha-referral-new' | 'asha-referrals' | 'asha-followup'
  // auth
  | 'pharmacy-register'

export type LegalPage =
  | 'privacy' | 'terms' | 'refund' | 'shipping' | 'disclaimer'
  | 'accessibility' | 'cookie' | 'acceptable-use' | 'security' | 'responsible-disclosure'

/** Per-medicine cart quantity cap (UI + store guard; API unchanged). */
export const MAX_CART_QTY = 10

export interface CartItem {
  pharmacyId: string
  pharmacyName: string
  medicineId?: string
  medicineName: string
  quantity: number
  price: number
  mrp?: number
  prescriptionRequired?: boolean
}

interface AppState {
  session: MockSession | null
  lang: Lang
  view: ViewKey
  viewParams: Record<string, string>
  cart: CartItem[]
  isChatOpen: boolean
  isNotificationsOpen: boolean
  theme: 'light' | 'dark'
  legalPage: LegalPage | null
  authView: AuthView
  // setters
  setSession: (s: MockSession | null) => void
  setLang: (l: Lang) => void
  setView: (v: ViewKey, params?: Record<string, string>) => void
  addToCart: (item: CartItem) => void
  removeFromCart: (idx: number) => void
  restoreCartItem: (idx: number, item: CartItem) => void
  updateCartQty: (idx: number, qty: number) => void
  clearCart: () => void
  setChatOpen: (open: boolean) => void
  setNotificationsOpen: (open: boolean) => void
  setTheme: (t: 'light' | 'dark') => void
  setLegalPage: (p: LegalPage | null) => void
  setAuthView: (v: AuthView) => void
  /**
   * Route -> store sync (AppShell, on mount/back/forward). Sets state
   * WITHOUT pushing a URL — the URL already says this. All in-app
   * navigation must keep using setView/setAuthView so the URL follows.
   */
  syncViewFromRoute: (v: ViewKey, params?: Record<string, string>) => void
  syncAuthViewFromRoute: (v: AuthView) => void
}

/**
 * Push a URL for a state navigation. Next patches history.pushState so
 * usePathname/useSearchParams update and the back button traverses these
 * entries; the route pages all render AppShell, which derives the view
 * from the pathname. No-op when already there (avoids duplicate history
 * entries when setView is called for the current screen).
 */
function pushUrl(url: string) {
  if (typeof window === 'undefined') return
  const current = `${window.location.pathname}${window.location.search}`
  if (current === url) return
  window.history.pushState(null, '', url)
}

function replaceUrl(url: string) {
  if (typeof window === 'undefined') return
  const current = `${window.location.pathname}${window.location.search}`
  if (current === url) return
  window.history.replaceState(null, '', url)
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      session: null,
      lang: 'en', // SSR/first paint and first-visit default (owner rule: English always; Hindi via selector)
      view: 'home',
      viewParams: {},
      cart: [],
      isChatOpen: false,
      isNotificationsOpen: false,
      theme: 'light',
      legalPage: null,
      authView: 'login',
      setSession: (s) => {
        // Logout or user switch: drop the previous user's cart + cached
        // PHI queries immediately (HIGH 25, shared devices).
        const prevUserId = get().session?.userId
        if (!s || (prevUserId && prevUserId !== s.userId)) {
          clearQueryCache()
          set({ cart: [], viewParams: {} })
        }
        set({ session: s, view: s ? defaultViewForRole(s.role) : 'home', authView: 'login' })
        // Server preferredLanguage (re-audit 2B): a language chosen on
        // another device follows the account at login — unless this
        // device already holds an explicit choice, which wins.
        if (s?.preferredLanguage) applyServerPreferredLanguage(s.preferredLanguage)
        if (typeof window === 'undefined') return
        if (s) {
          // Remember last-used role (per user) so next login opens in the
          // same role home; server record in /auth/switch-role covers new
          // devices. Landing hint only — server claims authorize.
          rememberLastRole(s.userId, s.role)
          // Land where the user was headed: a validated ?next= from the
          // auth guard wins; otherwise the role home. AppShell's route
          // sync then sets the exact view from the pathname.
          const next = new URLSearchParams(window.location.search).get('next')
          pushUrl(safeNextPath(next, s.role) || homePathForRole(s.role))
        } else {
          // Logout: replace (not push) so Back doesn't bounce through the
          // guard back into the signed-out shell.
          replaceUrl('/login')
        }
      },
      setLang: (l) => set({ lang: l }),
      setView: (v, params = {}) => {
        set({ view: v, viewParams: params })
        if (v === 'pharmacy-register') set({ authView: 'pharmacy-register' })
        const path = buildViewPath(v, params, get().session?.role)
        if (path) pushUrl(path)
      },
      addToCart: (item) => {
        const cart = [...get().cart]
        const idx = cart.findIndex((c) => c.pharmacyId === item.pharmacyId && c.medicineName === item.medicineName && c.medicineId === item.medicineId)
        if (idx >= 0) {
          cart[idx] = { ...cart[idx], quantity: Math.min(MAX_CART_QTY, cart[idx].quantity + item.quantity) }
        } else {
          cart.push({ ...item, quantity: Math.min(MAX_CART_QTY, Math.max(1, item.quantity)) })
        }
        set({ cart })
      },
      removeFromCart: (idx) => {
        const cart = [...get().cart]
        cart.splice(idx, 1)
        set({ cart })
      },
      restoreCartItem: (idx, item) => {
        const cart = [...get().cart]
        cart.splice(Math.min(Math.max(0, idx), cart.length), 0, {
          ...item,
          quantity: Math.min(MAX_CART_QTY, Math.max(1, item.quantity)),
        })
        set({ cart })
      },
      updateCartQty: (idx, qty) => {
        const cart = [...get().cart]
        if (idx < 0 || idx >= cart.length) return
        cart[idx] = { ...cart[idx], quantity: Math.min(MAX_CART_QTY, Math.max(1, qty)) }
        set({ cart })
      },
      clearCart: () => set({ cart: [] }),
      setChatOpen: (open) => set({ isChatOpen: open }),
      setNotificationsOpen: (open) => set({ isNotificationsOpen: open }),
      setTheme: (t) => set({ theme: t }),
      setLegalPage: (p) => set({ legalPage: p }),
      setAuthView: (v) => {
        set({ authView: v })
        if (v === 'pharmacy-register') set({ view: 'pharmacy-register' })
        // Preserve ?next=/?ref= across auth screens (login <-> forgot etc.)
        // so the post-login redirect and referral attribution survive.
        let url = buildAuthPath(v)
        if (typeof window !== 'undefined') {
          const keep = new URLSearchParams()
          const current = new URLSearchParams(window.location.search)
          for (const key of ['next', 'ref']) {
            const value = current.get(key)
            if (value) keep.set(key, value)
          }
          const qs = keep.toString()
          if (qs) url = `${url}?${qs}`
        }
        pushUrl(url)
      },
      syncViewFromRoute: (v, params = {}) => {
        const s = get()
        // Avoid clobbering identical state (and re-render loops) when the
        // pathname effect fires for the view setView just navigated to.
        if (s.view === v && JSON.stringify(s.viewParams) === JSON.stringify(params)) return
        set({ view: v, viewParams: params })
      },
      syncAuthViewFromRoute: (v) => {
        if (get().authView !== v) set({ authView: v })
      },
    }),
    {
      name: 'swasth-store',
      // Hydration mismatch root cause (re-audit 2026-12-24): sync
      // localStorage rehydrated during store creation, so a returning
      // Hindi/dark visitor's first client render differed from the
      // SSR HTML (English/light) on home + auth. Skip it here;
      // ThemeProvider rehydrates after mount, then the UI swaps.
      skipHydration: true,
      storage: createJSONStorage(() => (typeof window !== 'undefined' ? localStorage : (undefined as any))),
      // HIGH 25: session + cart are PHI — memory only, NEVER persisted to
      // localStorage. Session is restored from the httpOnly cookie on
      // reload (src/lib/client-session.ts); only lang/theme persist.
      partialize: (s) => ({ lang: s.lang, theme: s.theme }),
      version: 5,
      // No explicit language choice stored -> English default
      // (owner rule 2026-12-24; browser language never auto-switches,
      // reversing the audit-P0 Hindi-browser default). An explicit
      // choice (swasth-lang-chosen)
      // always wins. Runs on rehydrate, after hydration, so SSR HTML
      // and first client render match.
      migrate: (persisted: any) => {
        // v5: purge any session/cart persisted by older builds.
        if (persisted) { delete persisted.session; delete persisted.cart }
        if (persisted && typeof window !== 'undefined' && !localStorage.getItem('swasth-lang-chosen')) {
          persisted.lang = firstVisitLang(navigator.languages)
        }
        return persisted
      },
      merge: (persisted: any, current) => {
        const { session: _s, cart: _c, ...safePersisted } = persisted ?? {}
        const merged = { ...current, ...safePersisted }
        if (typeof window !== 'undefined' && !localStorage.getItem('swasth-lang-chosen')) {
          merged.lang = firstVisitLang(navigator.languages)
        }
        return merged
      },
    }
  )
)

export function defaultViewForRole(role: string): ViewKey {
  // Role-home landing view (patient mic home, pharmacy requests, doctor
  // appointments, lab queue, delivery, admin ops) — src/lib/role-home.ts.
  return roleHome(role).view as ViewKey
}

/**
 * Apply the account's server-side preferredLanguage on login / session
 * restore (re-audit 2B). Precedence: an explicit choice on THIS device
 * (LANG_CHOSEN_KEY) always wins — it is also PATCHed to the profile
 * when made while signed in, so the two agree. With no local choice,
 * the server value becomes the explicit choice (flag written, else
 * the store merge would reset to the English default on reload).
 * Invalid/disabled codes are ignored; English default is untouched.
 */
export function applyServerPreferredLanguage(code: unknown): void {
  if (typeof window === 'undefined' || typeof code !== 'string') return
  const lang = code.trim().toLowerCase()
  if (!isEnabledLang(lang)) return
  try {
    if (localStorage.getItem(LANG_CHOSEN_KEY)) return
    localStorage.setItem(LANG_CHOSEN_KEY, lang)
    writeLangCookie(lang)
  } catch {
    // storage unavailable: still apply for this session
  }
  if (useAppStore.getState().lang !== lang) useAppStore.setState({ lang })
}
