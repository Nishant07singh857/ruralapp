'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { MockSession } from '@/lib/session'
import { buildAuthPath, buildViewPath, homePathForRole, safeNextPath } from '@/lib/routes'

export type Lang = 'en' | 'hi' | 'mr' | 'bn' | 'ta'

export type AuthView = 'login' | 'register' | 'forgot' | 'reset' | 'pharmacy-register'

export type ViewKey =
  // patient
  | 'home' | 'find-medicine' | 'pharmacies' | 'prescriptions' | 'orders' | 'family' | 'records' | 'cart' | 'checkout' | 'request-create' | 'request-list' | 'request-detail' | 'medicine-detail' | 'order-detail' | 'prescription-upload' | 'doctors' | 'labs' | 'lab-booking' | 'lab-orders' | 'appointments' | 'book-appointment' | 'reviews' | 'support' | 'consents' | 'prescription-ocr' | 'voice-order' | 'referrals' | 'refills' | 'care-plan'
  // pharmacy
  | 'ph-dashboard' | 'ph-requests' | 'ph-orders' | 'ph-inventory' | 'ph-inventory-add' | 'ph-inventory-import' | 'ph-customers' | 'ph-earnings' | 'ph-order-detail' | 'ph-request-detail' | 'ph-forecast' | 'ph-subscription'
  // doctor
  | 'doc-dashboard' | 'doc-clinic-setup' | 'doc-patients' | 'doc-prescriptions' | 'doc-create-rx' | 'doc-appointments' | 'doc-subscription'
  // delivery partner
  | 'del-dashboard' | 'del-order-detail'
  // admin
  | 'admin-dashboard' | 'admin-users' | 'admin-pharmacies' | 'admin-medicines' | 'admin-orders' | 'admin-audit' | 'admin-analytics' | 'admin-support' | 'admin-reviews' | 'admin-fraud' | 'admin-coupons' | 'admin-settlements' | 'admin-privacy'
  // lab
  | 'lab-dashboard' | 'lab-orders' | 'lab-tests'
  // auth
  | 'pharmacy-register'

export type LegalPage =
  | 'privacy' | 'terms' | 'refund' | 'shipping' | 'disclaimer'
  | 'accessibility' | 'cookie' | 'acceptable-use' | 'security' | 'responsible-disclosure'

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
      lang: 'hi',
      view: 'home',
      viewParams: {},
      cart: [],
      isChatOpen: false,
      isNotificationsOpen: false,
      theme: 'light',
      legalPage: null,
      authView: 'login',
      setSession: (s) => {
        set({ session: s, view: s ? defaultViewForRole(s.role) : 'home', authView: 'login' })
        if (typeof window === 'undefined') return
        if (s) {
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
          cart[idx] = { ...cart[idx], quantity: cart[idx].quantity + item.quantity }
        } else {
          cart.push(item)
        }
        set({ cart })
      },
      removeFromCart: (idx) => {
        const cart = [...get().cart]
        cart.splice(idx, 1)
        set({ cart })
      },
      updateCartQty: (idx, qty) => {
        const cart = [...get().cart]
        if (idx < 0 || idx >= cart.length) return
        cart[idx] = { ...cart[idx], quantity: Math.max(1, qty) }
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
      storage: createJSONStorage(() => (typeof window !== 'undefined' ? localStorage : (undefined as any))),
      partialize: (s) => ({ session: s.session, lang: s.lang, theme: s.theme, cart: s.cart }),
      version: 2,
      // v2: Hindi-first default. Existing explicit choice (swasth-lang-chosen)
      // is re-applied by topbar; without it patients get Hindi.
      migrate: (persisted: any, version: number) => {
        if (version < 2 && persisted && typeof window !== 'undefined' && !localStorage.getItem('swasth-lang-chosen')) persisted.lang = 'hi'
        return persisted
      },
    }
  )
)

export function defaultViewForRole(role: string): ViewKey {
  switch (role) {
    case 'PATIENT':
    case 'FAMILY_MEMBER':
      return 'home'
    case 'PHARMACY_ADMIN':
    case 'PHARMACIST':
      return 'ph-dashboard'
    case 'DOCTOR':
      return 'doc-dashboard'
    case 'DELIVERY_PARTNER':
      return 'del-dashboard'
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return 'admin-dashboard'
    case 'LAB_ADMIN':
      return 'lab-dashboard'
    default:
      return 'home'
  }
}

