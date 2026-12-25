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
  Star as StarIcon, Gift, HeartHandshake, UserCircle, HandHelping, Ellipsis,
  Send, TriangleAlert, CalendarClock, ClipboardList, IdCard, Umbrella,
  Sun, Moon, Settings, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ROLES } from '@/lib/constants';

interface NavItem {
  key: ViewKey
  label: string
  icon: React.ComponentType<{ className?: string }>
  badge?: number
  /** Same view, scroll to a section id after navigating (delivery earnings). */
  anchor?: string
}

/**
 * Sidebar IA (48-term audit): long flat lists (patient 16 / admin 14 /
 * pharmacy 11) are grouped under headings, same idea as the patient
 * mobile "More" sheet — group-then-item instead of a full scan
 * (Hick's law). Patient reuses the existing nav.moreGroup.* keys.
 * Admin/pharmacy group keys do not exist in i18n yet, so each group
 * carries a fallbackKey (an existing label) shown until the i18n
 * worker adds: nav.group.admin.operations / .people / .trust /
 * .oversight and nav.group.pharmacy.daily / .stock / .business.
 * Short lists (doctor 7 / lab 3 / delivery 1) stay one unheaded group.
 */
interface NavGroup {
  headingKey?: string
  fallbackKey?: string
  items: NavItem[]
}

export function groupLabel(t: (k: string) => string, group: NavGroup): string | undefined {
  if (!group.headingKey) return undefined
  const label = t(group.headingKey)
  return label === group.headingKey && group.fallbackKey ? t(group.fallbackKey) : label
}

function patientGroups(t: (k: string) => string, cartCount: number): NavGroup[] {
  // 16 entries total, grouped Care (8) / Account (6) / Help (2) —
  // the old "12 core tasks max" comment was no longer true once
  // reviews/referrals/care-plan/profile gained entry points.
  // Pharmacies/requests/consents stay contextual (not permanent
  // entries), as before.
  return [
    {
      headingKey: 'nav.moreGroup.care',
      items: [
        { key: 'home', label: t('nav.home'), icon: Home },
        { key: 'find-medicine', label: t('nav.findMedicine'), icon: Search },
        { key: 'prescriptions', label: t('nav.prescriptions'), icon: FileText },
        { key: 'doctors', label: t('nav.doctors'), icon: Stethoscope },
        { key: 'appointments', label: t('nav.appointments'), icon: Calendar },
        { key: 'labs', label: t('nav.labs'), icon: FlaskConical },
        { key: 'refills', label: t('nav.refills'), icon: Repeat },
        { key: 'care-plan', label: t('nav.carePlan'), icon: HeartHandshake },
      ],
    },
    {
      headingKey: 'nav.moreGroup.account',
      items: [
        { key: 'orders', label: t('nav.orders'), icon: ShoppingBag },
        { key: 'cart', label: t('cart.title'), icon: ShoppingCart, badge: cartCount > 0 ? cartCount : undefined },
        { key: 'family', label: t('nav.family'), icon: Users },
        { key: 'records', label: t('nav.records'), icon: BookOpen },
        { key: 'consents', label: t('nav.consents'), icon: ShieldCheck },
        { key: 'abha', label: t('nav.abha'), icon: IdCard },
        { key: 'insurance', label: t('nav.insurance'), icon: Umbrella },
        { key: 'referrals', label: t('nav.referrals'), icon: Gift },
        { key: 'profile', label: t('nav.profile'), icon: UserCircle },
      ],
    },
    {
      headingKey: 'nav.moreGroup.help',
      items: [
        { key: 'reviews', label: t('nav.reviews'), icon: StarIcon },
        { key: 'support', label: t('nav.support'), icon: LifeBuoy },
        { key: 'settings', label: t('common.settings'), icon: Settings },
      ],
    },
  ]
}

export function pharmacyGroups(t: (k: string) => string): NavGroup[] {
  return [
    {
      headingKey: 'nav.group.pharmacy.daily',
      fallbackKey: 'phdash.requests',
      items: [
        { key: 'ph-dashboard', label: t('phdash.title'), icon: LayoutDashboard },
        { key: 'ph-requests', label: t('phdash.requests'), icon: Bell },
        { key: 'ph-orders', label: t('nav.orders'), icon: ShoppingBag },
        { key: 'ph-assisted', label: t('phdash.assisted'), icon: HandHelping },
      ],
    },
    {
      headingKey: 'nav.group.pharmacy.stock',
      fallbackKey: 'phdash.inventory',
      items: [
        { key: 'ph-inventory', label: t('phdash.inventory'), icon: Package },
        { key: 'ph-inventory-add', label: t('phdash.addInventory'), icon: PlusCircle },
        { key: 'ph-inventory-import', label: t('csvImport.title'), icon: UploadCloud },
        { key: 'ph-forecast', label: t('phdash.forecast'), icon: TrendingUp },
      ],
    },
    {
      headingKey: 'nav.group.pharmacy.business',
      fallbackKey: 'phdash.earnings',
      items: [
        { key: 'ph-customers', label: t('phdash.customers'), icon: Users },
        { key: 'ph-earnings', label: t('phdash.earnings'), icon: Wallet },
        { key: 'ph-subscription', label: t('nav.subscription'), icon: CreditCard },
        { key: 'ph-settings', label: t('common.settings'), icon: Settings },
      ],
    },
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
    { key: 'doc-settings', label: t('common.settings'), icon: Settings },
  ]
}

function adminGroups(t: (k: string) => string): NavGroup[] {
  return [
    {
      headingKey: 'nav.group.admin.operations',
      fallbackKey: 'admin.orders',
      items: [
        { key: 'admin-dashboard', label: t('admin.title'), icon: LayoutDashboard },
        { key: 'admin-orders', label: t('admin.orders'), icon: ShoppingBag },
        { key: 'admin-coupons', label: t('nav.coupons'), icon: Sparkles },
        { key: 'admin-settlements', label: t('settle.admin.nav'), icon: Landmark },
      ],
    },
    {
      headingKey: 'nav.group.admin.people',
      fallbackKey: 'admin.users',
      items: [
        { key: 'admin-users', label: t('admin.users'), icon: Users },
        { key: 'admin-pharmacies', label: t('admin.pharmacies'), icon: Store },
        { key: 'admin-verify', label: t('pubv2.verifyRegistrations'), icon: ShieldCheck },
      ],
    },
    {
      headingKey: 'nav.group.admin.trust',
      fallbackKey: 'admin.medicines',
      items: [
        { key: 'admin-medicines', label: t('admin.medicines'), icon: Pill },
        { key: 'admin-fraud', label: t('fraud.nav'), icon: ShieldAlert },
        { key: 'admin-reviews', label: t('review.admin.title'), icon: Star },
        { key: 'admin-privacy', label: t('privacy.title'), icon: ShieldCheck },
      ],
    },
    {
      headingKey: 'nav.group.admin.oversight',
      fallbackKey: 'admin.analytics',
      items: [
        { key: 'admin-analytics', label: t('admin.analytics'), icon: Activity },
        { key: 'admin-audit', label: t('admin.audit'), icon: History },
        { key: 'admin-support', label: t('support.admin.title'), icon: Headphones },
        { key: 'admin-settings', label: t('common.settings'), icon: Settings },
      ],
    },
  ]
}

function labNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'lab-dashboard', label: t('lab.dashboard'), icon: FlaskConical },
    { key: 'lab-orders', label: t('lab.recentOrders'), icon: Package },
    { key: 'lab-tests', label: t('lab.tests'), icon: FileText },
    { key: 'lab-settings', label: t('common.settings'), icon: Settings },
  ]
}

function deliveryNav(t: (k: string) => string): NavItem[] {
  return [
    { key: 'del-dashboard', label: t('delivery.dashboard'), icon: Truck },
    { key: 'del-orders', label: t('nav.orders'), icon: Package },
    { key: 'del-dashboard', label: t('pro3.del.earnings'), icon: Wallet, anchor: 'delivery-earnings' },
    { key: 'del-settings', label: t('common.settings'), icon: Settings },
  ]
}

// ASHA panel (10 screens): roz ke 4 kaam pehle (mobile bottom nav ke
// 4 tab yahi hain — Aaj/Gaon/Referral/Follow-up), phir visit/khatra/
// referral bhejna, aur purana assisted-ordering kaam More me taaki
// toote nahi. Parivaar/Maa/Bachcha card Gaon se khulte hain (detail
// screens, id chahiye) — unpar Gaon tab active dikhta hai.
function ashaGroups(t: (k: string) => string): NavGroup[] {
  return [
    {
      headingKey: 'asha.nav.groupDaily',
      fallbackKey: 'asha.title',
      items: [
        { key: 'asha-home', label: t('asha.nav.today'), icon: Home },
        { key: 'asha-village', label: t('asha.nav.village'), icon: Users },
        { key: 'asha-referrals', label: t('asha.nav.referrals'), icon: HeartHandshake },
        { key: 'asha-followup', label: t('asha.nav.followup'), icon: CalendarClock },
      ],
    },
    {
      headingKey: 'asha.nav.groupWork',
      fallbackKey: 'asha.title',
      items: [
        { key: 'asha-visit', label: t('asha.nav.visit'), icon: ClipboardList },
        { key: 'asha-danger', label: t('asha.nav.danger'), icon: TriangleAlert },
        { key: 'asha-referral-new', label: t('asha.nav.referralNew'), icon: Send },
        { key: 'ph-assisted', label: t('asha.nav.assisted'), icon: HandHelping },
        { key: 'asha-settings', label: t('common.settings'), icon: Settings },
      ],
    },
  ]
}

export function navGroupsForRole(
  role: string,
  t: (k: string) => string,
  cartCount: number,
): NavGroup[] {
  if (role === ROLES.PATIENT || role === ROLES.FAMILY_MEMBER) return patientGroups(t, cartCount)
  if (role === 'ASHA_WORKER') return ashaGroups(t)
  if (role === ROLES.PHARMACY_ADMIN || role === ROLES.PHARMACIST) return pharmacyGroups(t)
  if (role === ROLES.DOCTOR) return [{ items: doctorNav(t) }]
  if (role === ROLES.DELIVERY_PARTNER) return [{ items: deliveryNav(t) }]
  if (role === ROLES.LAB_ADMIN || role === 'LAB_OPERATOR') return [{ items: labNav(t) }]
  if (role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN || role === 'SUPPORT_AGENT') return adminGroups(t)
  return []
}

export function Sidebar() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)

  if (!session) return null

  const groups = navGroupsForRole(session.role, t, cart.length)
  // Every panel = pharmacy/Dribbble shell (owner 2026-12-25: "aishe hi
  // panel ka kar do complete, font size bhi same"): big sidebar all
  // features written, collapse = icon rail only, never both.
  return <PanelSidebar groups={groups} />

}

/**
 * Pharmacy shell, reference anatomy: white narrow icon rail (~52px,
 * thin outline icons, active = dark filled circle, avatar bottom) +
 * light ~210px sidebar (15px semibold title, 13px single-line nav
 * rows with trailing …, selected = white rounded-10 pill, section
 * label + View All, member row avatar28/name13/role11, gradient
 * promo card radius16 with dark pill button). Panel density
 * deviation documented in pharmacy.css. Rail-only 600–699px,
 * rail+sidebar from 700px (tablet), bottom nav below 600px.
 */
function PanelSidebar({ groups }: { groups: NavGroup[] }) {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  // Laptop sidebar andar-bahar (owner 2026-12-25): bada sidebar khula
  // ho toh icon rail NAHI dikhta; collapse (andar) click par sirf icon
  // rail dikhta hai. Choice yaad rehti hai.
  const [collapsed, setCollapsed] = React.useState(false)
  React.useEffect(() => {
    try { setCollapsed(window.localStorage.getItem('sw-panel-sidebar') === 'collapsed') } catch { /* private mode */ }
  }, [])
  const toggleSidebar = () => setCollapsed((c) => {
    try { window.localStorage.setItem('sw-panel-sidebar', c ? 'expanded' : 'collapsed') } catch { /* private mode */ }
    return !c
  })
  if (!session) return null
  const flat = groups.flatMap((g) => g.items)
  const initials = session.name.trim().split(/\s+/).map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'S'
  return (
    <aside className="hidden min-h-0 shrink-0 min-[600px]:flex">
      {/* Icon rail */}
      <div className={cn("w-[52px] shrink-0 flex-col items-center gap-1 border-e border-sw-hairline bg-white pb-[5.25rem] pt-3 transition-[opacity] duration-200 dark:border-[#1d453c] dark:bg-[#0a2620]", collapsed ? "flex" : "flex min-[700px]:hidden")}>
        <span aria-hidden className="mb-2 flex size-8 items-center justify-center rounded-[10px] bg-sw-mint text-[15px] font-bold text-sw-forest dark:bg-white/10 dark:text-sw-lime">
          {t('app.name').trim().charAt(0) || 'S'}
        </span>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={t('nav.allFeatures')}
          title={t('nav.allFeatures')}
          onClick={toggleSidebar}
          className="mb-1 hidden size-9 items-center justify-center rounded-full text-sw-ink/55 outline-none transition-colors duration-150 hover:bg-sw-sage hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 min-[700px]:flex dark:text-sw-cream/60 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <PanelLeftOpen className="size-[18px]" aria-hidden />
        </button>
        <nav aria-label={t('nav.allFeatures')} className="flex flex-col items-center gap-1">
          {flat.map((item) => {
            const Icon = item.icon
            const active = view === item.key
            return (
              <button
                key={item.key}
                type="button"
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => setView(item.key)}
                className={cn(
                  'flex size-9 items-center justify-center rounded-full outline-none transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 [&_svg]:[stroke-width:1.5]',
                  active
                    ? 'bg-[#0b3b36] text-white dark:bg-sw-lime dark:text-sw-forest'
                    : 'text-sw-ink/55 hover:bg-sw-sage hover:text-sw-ink dark:text-sw-cream/60 dark:hover:bg-white/10 dark:hover:text-white',
                )}
              >
                <Icon className="size-[18px]" />
              </button>
            )
          })}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-1.5">
          <button
            type="button"
            aria-pressed={dark}
            aria-label={dark ? t('theme.day') : t('theme.night')}
            title={dark ? t('theme.day') : t('theme.night')}
            onClick={() => setTheme(dark ? 'light' : 'dark')}
            className="flex size-9 items-center justify-center rounded-full text-sw-ink/55 outline-none transition-colors duration-150 hover:bg-sw-sage hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:text-sw-cream/60 dark:hover:bg-white/10 dark:hover:text-white"
          >
            {dark ? <Sun className="size-[18px]" aria-hidden /> : <Moon className="size-[18px]" aria-hidden />}
          </button>
          <button
            type="button"
            aria-label={`${session.name} — ${t('common.profile')}`}
            title={session.name}
            onClick={() => setView(flat[0]?.key ?? 'home')}
            className="flex size-8 items-center justify-center rounded-full bg-sw-mint text-[11px] font-bold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/10 dark:text-sw-lime"
          >
            {initials}
          </button>
        </div>
      </div>

      {/* Light sidebar */}
      <div className={cn("w-[218px] shrink-0 flex-col border-e border-sw-hairline bg-[#f7f8f4] transition-[opacity] duration-200 dark:border-[#1d453c] dark:bg-[#0c2a23]", collapsed ? "hidden" : "hidden min-[700px]:flex")}>
        <div className="px-4 pb-1 pt-4">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight text-sw-ink dark:text-sw-cream">
              {t('app.name')}
            </h2>
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-label={t('common.close')}
              title={t('common.close')}
              onClick={toggleSidebar}
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-sw-ink/55 outline-none transition-colors duration-150 hover:bg-white hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:text-sw-cream/60 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <PanelLeftClose className="size-[18px]" aria-hidden />
            </button>
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium capitalize leading-tight text-sw-muted">
            <span aria-hidden className="size-1.5 rounded-full bg-[#c6922a]" />
            {t(`role.${session.role}`)}
          </p>
        </div>
        <nav aria-label={t('nav.allFeatures')} className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2 scrollbar-thin">
          {groups.map((group, groupIndex) => {
            const heading = groupLabel(t, group)
            return (
              <section key={group.headingKey ?? `group-${groupIndex}`} aria-label={heading}>
                {heading ? (
                  <h3 className="px-1.5 pb-1 pt-3 text-[13px] font-semibold text-sw-ink/70 dark:text-sw-cream/70">
                    {heading}
                  </h3>
                ) : null}
                {group.items.map((item) => {
                  const Icon = item.icon
                  const active = view === item.key
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={item.label}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setView(item.key)}
                      className={cn(
                        'flex h-9 w-full items-center gap-2 rounded-[10px] px-2 text-start text-[13px] leading-none outline-none transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 [&_svg]:[stroke-width:1.5]',
                        active
                          ? 'bg-white font-semibold text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.10)] dark:bg-white/10 dark:text-sw-cream dark:shadow-none'
                          : 'font-normal text-sw-ink/75 hover:bg-white/70 hover:text-sw-ink dark:text-sw-cream/75 dark:hover:bg-white/5 dark:hover:text-white',
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badge ? (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-sw-mint px-1.5 text-[11px] font-bold tabular-nums text-sw-forest dark:bg-white/10 dark:text-sw-cream">
                          {item.badge}
                        </span>
                      ) : (
                        <Ellipsis aria-hidden className="size-3.5 shrink-0 text-sw-muted/60" />
                      )}
                    </button>
                  )
                })}
              </section>
            )
          })}

          {/* Member row: the signed-in user (real session data). */}
          <section aria-label={t('common.profile')}>
            <div className="flex items-center justify-between px-1.5 pb-1 pt-4">
              <h3 className="text-[13px] font-semibold text-sw-ink/70 dark:text-sw-cream/70">{t('common.profile')}</h3>
              <button
                type="button"
                onClick={() => setView(flat[flat.length - 1]?.key ?? 'home')}
                className="rounded-full text-[11px] font-medium text-sw-muted outline-none hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:text-sw-cream"
              >
                {t('common.viewAll')}
              </button>
            </div>
            <div className="flex items-center gap-2 px-1.5 py-1">
              <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sw-mint text-[10px] font-bold text-sw-forest dark:bg-white/10 dark:text-sw-lime">
                {initials}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium leading-tight text-sw-ink dark:text-sw-cream">{session.name}</span>
                <span className="block truncate text-[11px] capitalize leading-tight text-sw-muted">{t(`role.${session.role}`)}</span>
              </span>
            </div>
          </section>
        </nav>

      </div>
    </aside>
  )
}

// Mobile bottom nav, every panel (pharmacy/reel pattern, owner
// 2026-12-25): 4 main tabs icon+label, active filled emerald circle,
// NO More — every feature lives in the top hamburger drawer.
export function MobileNav() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const cartCount = useAppStore((s) => s.cart.length)

  if (!session) return null

  const flat = navGroupsForRole(session.role, t, cartCount).flatMap((g) => g.items)
  const priorityByRole: Record<string, ViewKey[]> = {
    PATIENT: ['home', 'find-medicine', 'cart', 'orders'],
    FAMILY_MEMBER: ['home', 'find-medicine', 'cart', 'orders'],
    PHARMACY_ADMIN: ['ph-dashboard', 'ph-requests', 'ph-orders', 'ph-inventory'],
    PHARMACIST: ['ph-dashboard', 'ph-requests', 'ph-orders', 'ph-inventory'],
    DOCTOR: ['doc-dashboard', 'doc-appointments', 'doc-patients', 'doc-prescriptions'],
    LAB_ADMIN: ['lab-dashboard', 'lab-orders', 'lab-tests', 'lab-settings'],
    LAB_OPERATOR: ['lab-dashboard', 'lab-orders', 'lab-tests', 'lab-settings'],
    DELIVERY_PARTNER: ['del-dashboard', 'del-orders', 'del-settings'],
    ASHA_WORKER: ['asha-home', 'asha-village', 'asha-referrals', 'asha-followup'],
    ADMIN: ['admin-dashboard', 'admin-orders', 'admin-verify', 'admin-support'],
    SUPER_ADMIN: ['admin-dashboard', 'admin-orders', 'admin-verify', 'admin-support'],
    SUPPORT_AGENT: ['admin-support', 'admin-dashboard', 'admin-orders', 'admin-users'],
  }
  const tabs = (priorityByRole[session.role] ?? [])
    .map((k) => flat.find((i) => i.key === k && !i.anchor)!)
    .filter(Boolean)
  if (tabs.length === 0) return null

  const tabActive = (key: ViewKey) =>
    view === key ||
    (key === 'asha-village' &&
      (view === 'asha-household' || view === 'asha-mother' || view === 'asha-child'))

  const shortTabLabel = (item: NavItem): string =>
    item.key === 'ph-requests' ? t('nav.short.requests')
    : item.key === 'ph-inventory' ? t('nav.short.stock')
    : item.key === 'doc-appointments' ? t('nav.short.appointments')
    : item.key === 'admin-verify' ? t('nav.short.verify')
    : item.key === 'asha-home' ? t('asha.nav.todayShort')
    : item.key === 'asha-village' ? t('asha.nav.villageShort')
    : item.key === 'asha-referrals' ? t('asha.nav.referralsShort')
    : item.key === 'asha-followup' ? t('asha.nav.followupShort')
    : item.key.endsWith('-dashboard') ? t('nav.home')
    : item.label

  return (
<<<<<<< HEAD
    <>
      <nav
        aria-label={t('nav.allFeatures')}
        className={cn(
          "fixed z-30 min-[600px]:hidden",
          isPharmacy
            // Reel exact: white bottom bar (68px + safe-area), icon+
            // label items, selected filled emerald circle.
            ? "inset-x-0 bottom-0 border-t border-sw-hairline bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgba(11,59,54,0.35)] dark:border-[#1d453c] dark:bg-[#0a2620]"
            : cn("bottom-3 rounded-full border border-sw-hairline bg-white/85 shadow-float dark:bg-[#0d2f2a]/92 backdrop-blur-xl", tabs.length + (overflow.length ? 1 : 0) === 1 ? "inset-x-0 mx-auto w-44" : "inset-x-3"),
        )}
        style={isPharmacy ? undefined : { marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className={isPharmacy ? "grid px-2" : "grid gap-1 px-1"} style={{ gridTemplateColumns: `repeat(${tabs.length + (overflow.length ? 1 : 0)}, minmax(0, 1fr))` }}>
          {tabs.map((item) => {
            // Dashboard tab reads as Home (house), More as ellipsis —
            // two grid icons side by side were indistinguishable.
            // Anchor tabs (delivery Earnings = same del-dashboard view,
            // scrolls to a section) keep their own icon/label and never
            // claim the active pill — warna do "Home" tab dikhte hain.
            const Icon = item.anchor ? item.icon : item.key.endsWith('-dashboard') ? Home : item.icon
            const active = !item.anchor && tabActive(item.key)
            return (
              <button
                key={`${item.key}-${item.anchor ?? ''}`}
                type="button"
                onClick={() => go(item.key, item.anchor)}
                aria-current={active ? 'page' : undefined}
                className={tabClass()}
              >
                <span className={tabPillClass(active)}>
                  <span className={tabIconWrap(active)}>
                    <Icon className={isPharmacy ? "size-5 shrink-0" : "h-6 w-6 shrink-0"} aria-hidden />
                  </span>
                  <span className={isPharmacy ? "max-w-full truncate whitespace-nowrap text-center leading-[1.15]" : "max-w-full whitespace-nowrap text-center text-[0.75rem] leading-[1.15]"}>{shortTabLabel(item)}</span>
                </span>
              </button>
            )
          })}
          {overflow.length > 0 && (
=======
    <nav
      aria-label={t('nav.allFeatures')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-sw-hairline bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgba(11,59,54,0.35)] min-[600px]:hidden dark:border-[#1d453c] dark:bg-[#0a2620]"
    >
      <div className="grid px-2" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((item) => {
          const Icon = item.key.endsWith('-dashboard') ? Home : item.icon
          const active = tabActive(item.key)
          return (
>>>>>>> 32970d4 (All panels pharmacy standard: shell, settings, ASHA admin switch, dead-code cleanup)
            <button
              key={item.key}
              type="button"
              onClick={() => setView(item.key)}
              aria-current={active ? 'page' : undefined}
              className="relative flex min-h-[68px] min-w-12 items-center justify-center px-1 outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50"
            >
              <span className={cn(
                'flex w-full flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-[11px] leading-tight tracking-tight transition-[color,transform] duration-200 motion-safe:active:scale-[0.98] [&_svg]:[stroke-width:1.5]',
                active ? 'font-semibold text-sw-forest dark:text-sw-lime' : 'font-medium text-sw-muted',
              )}>
                <span className={cn(
                  'flex size-9 items-center justify-center rounded-full transition-colors duration-200',
                  active ? 'bg-[#0b3b36] text-white dark:bg-sw-lime dark:text-sw-forest' : 'text-sw-muted',
                )}>
                  <Icon className="size-5 shrink-0" aria-hidden />
                </span>
<<<<<<< HEAD
                <span className={isPharmacy ? "max-w-full truncate whitespace-nowrap text-center leading-[1.15]" : "max-w-full whitespace-nowrap text-center text-[0.75rem] leading-[1.15]"}>{(() => { const cur = overflow.find((i) => i.key === view); return cur ? shortTabLabel(cur) : t('nav.more') })()}</span>
=======
                <span className="max-w-full truncate whitespace-nowrap text-center leading-[1.15]">{shortTabLabel(item)}</span>
                {item.badge ? <span aria-hidden className="absolute end-2 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-forest px-1 text-[11px] font-bold text-sw-lime">{item.badge}</span> : null}
>>>>>>> 32970d4 (All panels pharmacy standard: shell, settings, ASHA admin switch, dead-code cleanup)
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
