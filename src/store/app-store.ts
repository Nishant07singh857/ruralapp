'use client'

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { MockSession } from '@/lib/session'

export type Lang = 'en' | 'hi'

export type ViewKey =
  // patient
  | 'home' | 'find-medicine' | 'pharmacies' | 'prescriptions' | 'orders' | 'family' | 'records' | 'cart' | 'checkout' | 'request-create' | 'request-list' | 'request-detail' | 'medicine-detail' | 'order-detail' | 'prescription-upload' | 'doctors'
  // pharmacy
  | 'ph-dashboard' | 'ph-requests' | 'ph-orders' | 'ph-inventory' | 'ph-inventory-add' | 'ph-customers' | 'ph-earnings' | 'ph-order-detail' | 'ph-request-detail'
  // doctor
  | 'doc-dashboard' | 'doc-patients' | 'doc-prescriptions' | 'doc-create-rx'
  // admin
  | 'admin-dashboard' | 'admin-users' | 'admin-pharmacies' | 'admin-medicines' | 'admin-orders' | 'admin-audit' | 'admin-analytics'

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
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      session: null,
      lang: 'en',
      view: 'home',
      viewParams: {},
      cart: [],
      isChatOpen: false,
      isNotificationsOpen: false,
      theme: 'light',
      setSession: (s) => set({ session: s, view: s ? defaultViewForRole(s.role) : 'home' }),
      setLang: (l) => set({ lang: l }),
      setView: (v, params = {}) => set({ view: v, viewParams: params }),
      addToCart: (item) => {
        const cart = [...get().cart]
        const idx = cart.findIndex((c) => c.pharmacyId === item.pharmacyId && c.medicineName === item.medicineName)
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
    }),
    {
      name: 'swasth-store',
      storage: createJSONStorage(() => (typeof window !== 'undefined' ? localStorage : (undefined as any))),
      partialize: (s) => ({ session: s.session, lang: s.lang, theme: s.theme, cart: s.cart }),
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
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return 'admin-dashboard'
    default:
      return 'home'
  }
}
