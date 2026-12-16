'use client'

import * as React from 'react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import {
  Home, Search, Pill, FileText, ShoppingBag, Users, FilePlus2,
  Store, Bell, LayoutDashboard, Package, Wallet, ShoppingCart,
  Stethoscope, ShieldCheck, Activity, BookOpen,
  PlusCircle, History, FlaskConical, Calendar, Headphones, LifeBuoy, Star,
  TrendingUp, UploadCloud, ShieldAlert, Truck, Sparkles, CreditCard, Repeat, Landmark,
  Star as StarIcon, Gift, HeartHandshake, UserCircle, HandHelping, LayoutGrid,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ROLES } from '@/lib/constants';
import { PatientMobileNav } from '@/components/app/patient/mobile-nav'
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from '@/components/ui/sheet'
import { Wordmark } from '@/components/design/wordmark'

interface NavItem {
  key: ViewKey
  label: string
  icon: React.ComponentType<{ className?: string }>
}

function patientNav(t: (k: string) => string, cartCount: number): NavItem[] {
  // Anti-bloat gate (2026-12-12 feature research): patient sidebar = 12
  // core tasks max. Pharmacies/requests/reviews/consents/care-plan/
  // referrals stay in the one app, reached contextually or via
  // assisted/support — not permanent entries confusing a new patient.
  return [
    { key: 'home', label: t('nav.home'), icon: Home },
    { key: 'find-medicine', label: t('nav.findMedicine'), icon: Search },
    { key: 'orders', label: t('nav.orders'), icon: ShoppingBag },
    { key: 'cart', label: t('cart.title'), icon: ShoppingCart },
    { key: 'prescriptions', label: t('nav.prescriptions'), icon: FileText },
    { key: 'doctors', label: t('nav.doctors'), icon: Stethoscope },
    { key: 'appointments', label: t('nav.appointments'), icon: Calendar },
    { key: 'labs', label: t('nav.labs'), icon: FlaskConical },
    { key: 'refills', label: t('nav.refills'), icon: Repeat },
    { key: 'family', label: t('nav.family'), icon: Users },
    { key: 'records', label: t('nav.records'), icon: BookOpen },
    // Final-audit: reviews/referrals/care-plan were built but had zero
    // entry points; profile had no screen. All reachable from nav now.
    { key: 'care-plan', label: t('nav.carePlan'), icon: HeartHandshake },
    { key: 'reviews', label: t('nav.reviews'), icon: StarIcon },
    { key: 'referrals', label: t('nav.referrals'), icon: Gift },
    { key: 'profile', label: t('nav.profile'), icon: UserCircle },
    { key: 'support', label: t('nav.support'), icon: LifeBuoy },
  ].map((item) => {
    if (item.key === 'cart') {
      return { ...item, badge: cartCount > 0 ? cartCount : undefined }
    }
    return item
  }) as NavItem[]
}

function pharmacyNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'ph-dashboard', label: t('phdash.title'), icon: LayoutDashboard },
    { key: 'ph-requests', label: t('phdash.requests'), icon: Bell },
    { key: 'ph-orders', label: t('nav.orders'), icon: ShoppingBag },
    { key: 'ph-inventory', label: t('phdash.inventory'), icon: Package },
    { key: 'ph-inventory-add', label: t('phdash.addInventory'), icon: PlusCircle },
    { key: 'ph-inventory-import', label: t('csvImport.title'), icon: UploadCloud },
    { key: 'ph-customers', label: t('phdash.customers'), icon: Users },
    { key: 'ph-assisted', label: t('phdash.assisted'), icon: HandHelping },
    { key: 'ph-forecast', label: t('phdash.forecast'), icon: TrendingUp },
    { key: 'ph-earnings', label: t('phdash.earnings'), icon: Wallet },
    { key: 'ph-subscription', label: t('nav.subscription'), icon: CreditCard },
  ]
}

function doctorNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'doc-dashboard', label: t('docdash.title'), icon: LayoutDashboard },
    { key: 'doc-appointments', label: t('nav.appointments'), icon: Calendar },
    { key: 'doc-patients', label: t('doc.patients'), icon: Users },
    { key: 'doc-prescriptions', label: t('doc.prescriptions'), icon: FileText },
    { key: 'doc-create-rx', label: t('doc.createRx'), icon: FilePlus2 },
      { key: 'doc-clinic-setup', label: t('pubv2.myClinic'), icon: Store },
    { key: 'doc-subscription', label: t('nav.subscription'), icon: CreditCard },
  ]
}

function adminNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'admin-dashboard', label: t('admin.title'), icon: LayoutDashboard },
    { key: 'admin-users', label: t('admin.users'), icon: Users },
    { key: 'admin-pharmacies', label: t('admin.pharmacies'), icon: Store },
    { key: 'admin-verify', label: t('pubv2.verifyRegistrations'), icon: ShieldCheck },
    { key: 'admin-medicines', label: t('admin.medicines'), icon: Pill },
    { key: 'admin-orders', label: t('admin.orders'), icon: ShoppingBag },
    { key: 'admin-coupons', label: t('nav.coupons'), icon: Sparkles },
    { key: 'admin-settlements', label: t('settle.admin.nav') === 'settle.admin.nav' ? 'Settlements' : t('settle.admin.nav'), icon: Landmark },
    { key: 'admin-fraud', label: t('fraud.nav'), icon: ShieldAlert },
    { key: 'admin-support', label: t('support.admin.title'), icon: Headphones },
    { key: 'admin-audit', label: t('admin.audit'), icon: History },
    { key: 'admin-analytics', label: t('admin.analytics'), icon: Activity },
    { key: 'admin-reviews', label: t('review.admin.title') === 'review.admin.title' ? 'Reviews moderation' : t('review.admin.title'), icon: Star },
    { key: 'admin-privacy', label: t('privacy.title'), icon: ShieldCheck },
  ]
}

function labNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'lab-dashboard', label: t('lab.dashboard'), icon: FlaskConical },
    { key: 'lab-orders', label: t('lab.recentOrders'), icon: Package },
    { key: 'lab-tests', label: t('lab.tests'), icon: FileText },
  ]
}

function deliveryNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'del-dashboard', label: t('delivery.dashboard'), icon: Truck },
  ]
}

export function Sidebar() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)

  if (!session) return null

  let items: NavItem[] = []
  if (session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) {
    items = patientNav(t, cart.length)
  } else if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) {
    items = pharmacyNav(t)
  } else if (session.role === ROLES.DOCTOR) {
    items = doctorNav(t)
  } else if (session.role === ROLES.DELIVERY_PARTNER) {
    items = deliveryNav(t)
  } else if (session.role === ROLES.LAB_ADMIN || session.role === 'LAB_OPERATOR') {
    items = labNav(t)
  } else if (session.role === 'ASHA_WORKER') {
    items = pharmacyNav(t)
  } else if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN || session.role === 'SUPPORT_AGENT') {
    items = adminNav(t)
  }

  return (
    <aside className="hidden min-h-0 w-24 shrink-0 flex-col bg-sw-forest text-sw-cream min-[600px]:flex min-[840px]:w-56 min-[1200px]:w-64">
      <div className="overflow-hidden px-1 pb-2 pt-5 text-center min-[840px]:px-6 min-[840px]:text-start">
        <Wordmark label={t('app.name')} size="sm" tone="light" className="max-w-full" />
        <div className="mt-1 hidden text-sm capitalize text-sw-cream/70 min-[840px]:block">{t(`role.${session.role}`)}</div>
      </div>
      <nav aria-label={t('nav.allFeatures')} className="flex-1 overflow-y-auto scrollbar-thin py-2">
        {items.map((item) => {
          const Icon = item.icon
          const active = view === item.key
          return (
            <button
              key={item.key}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => setView(item.key)}
              className={cn(
                'relative mx-2 my-0.5 flex min-h-14 w-[calc(100%-1rem)] flex-col items-center justify-center gap-1 rounded-[20px] px-1 py-2 text-center text-[13px] leading-tight outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-sw-lime/70 motion-safe:active:scale-[0.98] min-[840px]:mx-3 min-[840px]:min-h-12 min-[840px]:w-[calc(100%-1.5rem)] min-[840px]:flex-row min-[840px]:justify-start min-[840px]:gap-3 min-[840px]:rounded-full min-[840px]:px-4 min-[840px]:py-2.5 min-[840px]:text-start min-[840px]:text-base',
                active ? 'bg-sw-lime font-bold text-sw-forest' : 'font-semibold text-sw-cream/80 hover:bg-white/10 hover:text-white'
              )}
            >
              <Icon className="h-6 w-6 shrink-0 min-[840px]:h-4.5 min-[840px]:w-4.5" />
              <span className="max-w-full text-balance break-words [overflow-wrap:anywhere] min-[840px]:min-w-0 min-[840px]:flex-1 min-[840px]:truncate min-[840px]:text-start">{item.label}</span>
              {(item as any).badge ? (
                <span className={`absolute end-1 top-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-sm font-bold min-[840px]:static min-[840px]:ms-auto ${active ? 'bg-sw-forest text-sw-lime' : 'bg-white/15 text-sw-cream'}`}>
                  {(item as any).badge}
                </span>
              ) : null}
            </button>
          )
        })}
      </nav>
      <div className="px-2 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm text-sw-cream/70 min-[840px]:p-5 min-[840px]:pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-center gap-1.5 min-[840px]:justify-start">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span className="hidden min-[840px]:inline">{t('pubv2.secureAccess')}</span>
        </div>
      </div>
    </aside>
  )
}

// Mobile bottom nav for work/partner roles. Same pattern as the patient
// nav: up to 4 primary tabs + a "More" sheet holding EVERY remaining
// item, so nothing is unreachable on a phone (previously a 5-item slice
// hid e.g. pharmacy earnings/subscription, doctor clinic/subscription
// and most of admin). Roles with <=5 items (lab 3, delivery 1) show
// them all as tabs, no sheet needed. ASHA's home is assisted ordering
// and a support agent's home is the support queue, so those lead their
// tab row instead of being buried past item 5.
export function MobileNav() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const [moreOpen, setMoreOpen] = React.useState(false)

  if (!session) return null

  // Patients get the 4-tab + More-sheet nav (all features reachable on mobile).
  if (session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) {
    return <PatientMobileNav />
  }

  const leadWith = (items: NavItem[], key: ViewKey) => {
    const i = items.findIndex((item) => item.key === key)
    return i > 0 ? [items[i], ...items.filter((_, j) => j !== i)] : items
  }

  let items: NavItem[] = []
  if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) items = pharmacyNav(t)
  else if (session.role === ROLES.DOCTOR) items = doctorNav(t)
  else if (session.role === ROLES.DELIVERY_PARTNER) items = deliveryNav(t)
  else if (session.role === ROLES.LAB_ADMIN || session.role === 'LAB_OPERATOR') items = labNav(t)
  else if (session.role === 'ASHA_WORKER') items = leadWith(pharmacyNav(t), 'ph-assisted')
  else if (session.role === 'SUPPORT_AGENT') items = leadWith(adminNav(t), 'admin-support')
  else if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN) items = adminNav(t)

  if (items.length === 0) return null

  const tabs = items.length > 5 ? items.slice(0, 4) : items
  const overflow = items.length > 5 ? items.slice(4) : []
  const moreActive = overflow.some((item) => item.key === view)

  const go = (key: ViewKey) => {
    setMoreOpen(false)
    setView(key)
  }

  const tabClass = () =>
    cn(
      'relative flex min-h-14 items-center justify-center px-1 py-1.5 outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50'
    )
  const tabPillClass = (active: boolean) =>
    cn(
      'flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[13px] leading-tight transition-colors',
      active ? 'bg-sw-lime font-semibold text-sw-forest' : 'text-sw-muted'
    )

  return (
    <>
      <nav aria-label={t('nav.allFeatures')} className="fixed inset-x-0 bottom-0 z-30 border-t border-sw-hairline bg-sw-card pb-[env(safe-area-inset-bottom)] min-[600px]:hidden">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length + (overflow.length ? 1 : 0)}, minmax(0, 1fr))` }}>
          {tabs.map((item) => {
            const Icon = item.icon
            const active = view === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => go(item.key)}
                aria-current={active ? 'page' : undefined}
                className={tabClass()}
              >
                <span className={tabPillClass(active)}>
                  <Icon className="h-6 w-6" />
                  <span className="max-w-full truncate whitespace-nowrap leading-tight">{item.key === 'ph-requests' ? t('nav.short.requests') : item.key === 'ph-inventory' ? t('nav.short.stock') : item.key.endsWith('-dashboard') ? t('nav.home') : item.label.split(' ')[0]}</span>
                </span>
              </button>
            )
          })}
          {overflow.length > 0 && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-current={moreActive ? 'page' : undefined}
              className={tabClass()}
            >
              <span className={tabPillClass(moreActive)}>
                <LayoutGrid className="h-6 w-6" />
                <span className="max-w-full truncate leading-none">{t('nav.more')}</span>
              </span>
            </button>
          )}
        </div>
      </nav>

      {overflow.length > 0 && (
        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto rounded-t-[28px] border-sw-hairline bg-sw-cream pb-[env(safe-area-inset-bottom)]">
            <SheetHeader>
              <SheetTitle>{t('nav.allFeatures')}</SheetTitle>
              <SheetDescription>{t(`role.${session.role}`)}</SheetDescription>
            </SheetHeader>
            <div className="grid grid-cols-3 gap-2 px-4 pb-6">
              {overflow.map((item) => {
                const Icon = item.icon
                const active = view === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => go(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-[20px] border px-2 py-3 text-center text-sm leading-tight outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
                      active
                        ? 'border-transparent bg-sw-lime font-semibold text-sw-forest'
                        : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'
                    )}
                  >
                    <Icon className="h-6 w-6" aria-hidden />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}
