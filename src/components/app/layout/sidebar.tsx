'use client'

import * as React from 'react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedSheetClose } from '@/components/app/common/confirm-dialog'
import {
  Home, Search, Pill, FileText, ShoppingBag, Users, FilePlus2,
  Store, Bell, LayoutDashboard, Package, Wallet, ShoppingCart,
  Stethoscope, ShieldCheck, Activity, BookOpen,
  PlusCircle, History, FlaskConical, Calendar, Headphones, LifeBuoy, Star,
  TrendingUp, UploadCloud, ShieldAlert, Truck, Sparkles, CreditCard, Repeat, Landmark,
  Star as StarIcon, Gift, HeartHandshake, UserCircle, HandHelping, Ellipsis,
  Send, TriangleAlert, CalendarClock, ClipboardList, IdCard, Umbrella,
  Sun, Moon, ChevronRight, Settings, PanelLeftClose, PanelLeftOpen,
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
      ],
    },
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
    { key: 'del-orders', label: t('nav.orders'), icon: Package },
    { key: 'del-dashboard', label: t('pro3.del.earnings'), icon: Wallet, anchor: 'delivery-earnings' },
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
      ],
    },
  ]
}

function navGroupsForRole(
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
  // Pharmacy shell = exact Dribbble three-zone board (white 52px icon
  // rail + 210px light sidebar + pale canvas), scoped to this role.
  // Other roles keep the forest rail exactly as before.
  const isPharmacy = session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST
  if (isPharmacy) return <PharmacySidebar groups={groups} />

  return (
    <aside
      className={cn(
        'hidden min-h-0 shrink-0 min-[600px]:flex',
        isPharmacy
          ? 'w-[5.5rem] flex-col border-e border-sw-hairline bg-[#f4f6f1] text-sw-ink min-[840px]:w-56 min-[1200px]:w-[19rem] min-[1200px]:flex-row dark:border-[#1d453c] dark:bg-[#0a2620] dark:text-sw-cream'
          : 'sw-rail w-24 flex-col text-sw-cream shadow-float min-[840px]:w-52 min-[1200px]:w-60',
      )}
    >
      {isPharmacy ? (
        <div className="sw-rail hidden w-[4.5rem] shrink-0 flex-col items-center gap-2 px-2 py-5 min-[1200px]:flex">
          <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-sw-lime text-lg font-bold text-sw-forest">
            {t('app.name').trim().charAt(0) || 'S'}
          </span>
          <span aria-hidden className="my-2 h-px w-8 bg-white/15" />
          {groups.map((group, groupIndex) => {
            const first = group.items[0]
            if (!first) return null
            const GroupIcon = first.icon
            const groupActive = group.items.some((item) => view === item.key)
            const label = groupLabel(t, group) ?? first.label
            return (
              <button
                key={group.headingKey ?? `rail-${groupIndex}`}
                type="button"
                title={label}
                aria-label={label}
                aria-current={groupActive ? 'page' : undefined}
                onClick={() => setView(first.key)}
                className={cn(
                  'flex size-12 shrink-0 items-center justify-center rounded-full outline-none transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-sw-lime/70',
                  groupActive
                    ? 'bg-sw-lime text-sw-forest'
                    : 'text-sw-cream/75 hover:bg-white/10 hover:text-white',
                )}
              >
                <GroupIcon className="h-5 w-5" />
              </button>
            )
          })}
          <span aria-hidden className="mt-auto flex size-11 items-center justify-center rounded-full bg-white/10 text-sw-lime">
            <ShieldCheck className="h-5 w-5" />
          </span>
        </div>
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="overflow-hidden px-1 pb-2 pt-5 text-center min-[840px]:px-6 min-[840px]:text-start">
        <Wordmark label={t('app.name')} size="sm" tone={isPharmacy ? 'dark' : 'light'} className="max-w-full" />
        <div className="mt-2 hidden min-[840px]:block">
          <span className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold capitalize leading-tight',
            isPharmacy
              ? 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-cream'
              : 'bg-white/10 text-sw-cream/85',
          )}>
            <span aria-hidden className={cn('size-1.5 rounded-full', isPharmacy ? 'bg-[#c6922a]' : 'bg-sw-lime')} />
            {t(`role.${session.role}`)}
          </span>
        </div>
      </div>
      <nav aria-label={t('nav.allFeatures')} className="flex-1 overflow-y-auto scrollbar-thin py-2">
        {groups.map((group, groupIndex) => {
          const heading = groupLabel(t, group)
          return (
          <section key={group.headingKey ?? `group-${groupIndex}`} aria-label={heading} className={groupIndex > 0 ? 'mt-3' : undefined}>
            {heading ? (
              <h3 className={cn(
                'hidden px-7 pb-1 pt-2 font-semibold min-[840px]:block',
                isPharmacy ? 'text-xs text-sw-muted dark:text-sw-cream/70' : 'text-sm font-bold uppercase tracking-[0.08em] text-sw-cream/75',
              )}>
                {heading}
              </h3>
            ) : null}
            {group.items.map((item) => {
          const Icon = item.icon
          const active = (view === item.key && !item.anchor) ||
            (item.key === 'asha-village' &&
              (view === 'asha-household' || view === 'asha-mother' || view === 'asha-child'))
          return (
            <button
              key={`${item.key}-${item.anchor ?? ''}`}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                setView(item.key)
                if (item.anchor) {
                  const anchor = item.anchor
                  let tries = 0
                  const scroll = () => {
                    const el = document.getElementById(anchor)
                    if (el) el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
                    else if (++tries < 20) setTimeout(scroll, 150)
                  }
                  requestAnimationFrame(scroll)
                }
              }}
              className={cn(
                'sw-press group relative mx-2 my-1 flex min-h-14 w-[calc(100%-1rem)] flex-col items-center justify-center gap-1 px-1 py-2 text-center leading-tight outline-none min-[840px]:mx-3 min-[840px]:min-h-12 min-[840px]:w-[calc(100%-1.5rem)] min-[840px]:flex-row min-[840px]:justify-start min-[840px]:gap-3 min-[840px]:rounded-full min-[840px]:px-4 min-[840px]:py-2 min-[840px]:text-start',
                isPharmacy
                  // 14px floor at the narrow rail, 16px in the light
                  // sidebar — never the old 11px nav label.
                  ? 'rounded-[1.25rem] text-xs focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 min-[840px]:text-sm'
                  : 'rounded-card text-sm focus-visible:ring-[3px] focus-visible:ring-sw-lime/70 min-[840px]:text-base',
                active
                  ? isPharmacy
                    ? 'bg-sw-mint font-semibold text-sw-forest dark:bg-sw-lime dark:text-sw-forest'
                    : 'bg-sw-lime font-bold text-sw-forest shadow-lift'
                  : isPharmacy
                    ? 'font-medium text-sw-ink/75 hover:bg-white hover:text-sw-forest dark:text-sw-cream/80 dark:hover:bg-white/10 dark:hover:text-white'
                    : 'font-semibold text-sw-cream/80 hover:bg-white/10 hover:text-white min-[840px]:hover:translate-x-0.5 min-[840px]:rtl:hover:-translate-x-0.5'
              )}
            >
              {active ? (
                <span
                  aria-hidden
                  className={cn('sw-nav-in absolute start-0 top-1/2 hidden h-6 w-1 -translate-y-1/2 rounded-full min-[840px]:block', isPharmacy ? 'bg-[#c6922a]' : 'bg-sw-forest')}
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  'flex shrink-0 items-center justify-center rounded-full transition-transform duration-200',
                  active
                    ? 'size-8 bg-sw-forest text-sw-lime min-[840px]:size-7'
                    : isPharmacy
                      ? 'size-8 bg-white text-sw-olive ring-1 ring-sw-hairline group-hover:scale-105 min-[840px]:size-7 dark:bg-white/10 dark:text-sw-lime dark:ring-white/10'
                      : 'size-8 bg-white/8 text-sw-cream/85 group-hover:scale-105 min-[840px]:size-7'
                )}
              >
                <Icon className="h-5 w-5 min-[840px]:h-4.5 min-[840px]:w-4.5" />
              </span>
              <span className="max-w-full text-balance [overflow-wrap:normal] [word-break:normal] min-[840px]:min-w-0 min-[840px]:flex-1 min-[840px]:leading-tight min-[840px]:text-start">{item.label}</span>
              {item.badge ? (
                <span className={`absolute end-1 top-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 font-bold min-[840px]:static min-[840px]:ms-auto ${isPharmacy ? 'text-xs' : 'text-sm'} ${active ? 'bg-sw-forest text-sw-lime' : isPharmacy ? 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-cream' : 'bg-white/15 text-sw-cream'}`}>
                  {item.badge}
                </span>
              ) : null}
            </button>
            )
            })}
          </section>
          )
        })}
      </nav>
      <div className={cn(
        'px-2 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm min-[840px]:p-4 min-[840px]:pb-[max(1.25rem,env(safe-area-inset-bottom))]',
        isPharmacy ? 'text-sw-muted dark:text-sw-cream/70' : 'text-sw-cream/70',
      )}>
        <div className={cn(
          'flex items-center justify-center gap-2 rounded-[1.25rem] border px-2 py-2.5 min-[840px]:justify-start min-[840px]:px-3.5',
          isPharmacy
            ? 'border-sw-hairline bg-white dark:border-white/10 dark:bg-white/5'
            : 'border-white/10 bg-white/6',
        )}>
          <span aria-hidden className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-full',
            isPharmacy ? 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime' : 'bg-sw-lime/20 text-sw-lime',
          )}>
            <ShieldCheck className="h-4 w-4" />
          </span>
          <span className="hidden font-medium leading-snug min-[840px]:inline">{t('pubv2.secureAccess')}</span>
        </div>
      </div>
      </div>
    </aside>
  )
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
function PharmacySidebar({ groups }: { groups: NavGroup[] }) {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const setChatOpen = useAppStore((s) => s.setChatOpen)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  // Laptop sidebar andar-bahar (owner 2026-12-25): bada sidebar khula
  // ho toh icon rail NAHI dikhta; collapse (andar) click par sirf icon
  // rail dikhta hai. Choice yaad rehti hai.
  const [collapsed, setCollapsed] = React.useState(false)
  React.useEffect(() => {
    try { setCollapsed(window.localStorage.getItem('sw-ph-sidebar') === 'collapsed') } catch { /* private mode */ }
  }, [])
  const toggleSidebar = () => setCollapsed((c) => {
    try { window.localStorage.setItem('sw-ph-sidebar', c ? 'expanded' : 'collapsed') } catch { /* private mode */ }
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
            onClick={() => setView('ph-dashboard')}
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
          <section aria-label={t('phdash.customers')}>
            <div className="flex items-center justify-between px-1.5 pb-1 pt-4">
              <h3 className="text-[13px] font-semibold text-sw-ink/70 dark:text-sw-cream/70">{t('phdash.customers')}</h3>
              <button
                type="button"
                onClick={() => setView('ph-customers')}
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

        {/* Gradient promo: Saathi assistant (reference AI card). */}
        <div className="px-3 pb-[5.25rem] pt-2">
          <div className="ph-promo p-3.5">
            <p className="text-[16px] font-semibold leading-tight">{t('chat.title')}</p>
            <p className="mt-1 text-[11px] leading-snug opacity-80">{t('chat.subtitle')}</p>
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="mt-3 flex h-9 w-full items-center justify-between rounded-full bg-[#0b3b36] px-3.5 text-[13px] font-medium text-white outline-none transition-colors duration-150 hover:bg-[#0e463f] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-sw-lime dark:text-sw-forest"
            >
              {t('chat.open')}
              <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}

// Mobile bottom nav for work/partner roles. Same pattern as the patient
// nav: 4 tabs total (3 primary + a "More" sheet holding EVERY remaining
// item), so labels never crowd or clip and nothing is unreachable on a
// phone. Roles with <=4 items (lab 3, delivery 1) show them all as
// tabs, no sheet needed. ASHA panel ke 4 tab pakke hain
// (Aaj/Gaon/Referral/Follow-up) + More sheet me visit/khatra/referral
// bhejna aur purana assisted-ordering. Support agent's home is the
// support queue, so it leads the tab row instead of the sheet.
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

  const groups = navGroupsForRole(session.role, t, 0)
  const flat = groups.flatMap((g) => g.items)
  let items: NavItem[] = flat
  if (session.role === 'SUPPORT_AGENT') items = leadWith(flat, 'admin-support')
  // Admin roz ka kaam pehle: Home / Orders / Verify tab par, Coupons More me.
  if (session.role === ROLES.ADMIN || session.role === ROLES.SUPER_ADMIN) {
    const priority: ViewKey[] = ['admin-dashboard', 'admin-orders', 'admin-verify', 'admin-support', 'admin-settlements']
    items = [...priority.map((k) => flat.find((i) => i.key === k)!).filter(Boolean),
      ...flat.filter((i) => !priority.includes(i.key))]
  }

  if (items.length === 0) return null

  // ASHA: 4 pakke tab + More (assisted More me). Pharmacy (reel
  // reference): 5 max — Home/Requests/Orders/Inventory + More hub.
  // Baaki role: 3 + More.
  const isAsha = session.role === 'ASHA_WORKER'
  const isPharmacyNav = session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST
  const phPriority: ViewKey[] = ['ph-dashboard', 'ph-requests', 'ph-orders', 'ph-inventory']
  const phTabs = phPriority.map((k) => flat.find((i) => i.key === k)!).filter(Boolean)
  const tabs = isPharmacyNav ? phTabs : isAsha ? items.slice(0, 4) : items.length > 4 ? items.slice(0, 3) : items
  // Pharmacy: NO More in bottom nav — remaining sections live in the
  // top hamburger drawer (topbar). Bottom nav = 4 main sections only.
  const overflow = isPharmacyNav ? [] : isAsha ? items.slice(4) : items.length > 4 ? items.slice(3) : []
  const moreActive = overflow.some((item) => item.key === view)
  const tabActive = (key: ViewKey) =>
    view === key ||
    (key === 'asha-village' &&
      (view === 'asha-household' || view === 'asha-mother' || view === 'asha-child'))

  const go = (key: ViewKey, anchor?: string) => {
    setMoreOpen(false)
    setView(key)
    if (anchor) {
      requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }))
    }
  }

  // Tab label chhota rakho: poora label ~90px tab me beech se kat-ta
  // hai ("Verify registratio/ns", re-audit 2026-12-21). Sidebar/More
  // sheet me poora label hi rehta hai.
  const shortTabLabel = (item: NavItem): string =>
    item.anchor ? item.label
    : item.key === 'ph-requests' ? t('nav.short.requests')
    : item.key === 'ph-inventory' ? t('nav.short.stock')
    : item.key === 'doc-appointments' ? t('nav.short.appointments')
    : item.key === 'admin-verify' ? t('nav.short.verify')
    : item.key === 'asha-home' ? t('asha.nav.todayShort')
    : item.key === 'asha-village' ? t('asha.nav.villageShort')
    : item.key === 'asha-referrals' ? t('asha.nav.referralsShort')
    : item.key === 'asha-followup' ? t('asha.nav.followupShort')
    : item.key.endsWith('-dashboard') ? t('nav.home')
    : item.label

  const isPharmacy = session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST
  const tabClass = () =>
    isPharmacy
      ? 'relative flex min-h-[68px] min-w-12 items-center justify-center px-1 outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50'
      : 'relative flex min-h-16 items-center justify-center px-1 py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50'
  const tabPillClass = (active: boolean) =>
    isPharmacy
      // Reel reference: icon + label, active = filled emerald circle
      // around the icon, label semibold emerald below.
      ? cn(
          'flex w-full flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-[11px] leading-tight tracking-tight transition-[color,transform] duration-200 motion-safe:active:scale-[0.98] [&_svg]:[stroke-width:1.5]',
          active ? 'font-semibold text-sw-forest dark:text-sw-lime' : 'font-medium text-sw-muted',
        )
      : cn(
          'flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 leading-tight tracking-tight transition-[color,background-color,transform] duration-200 motion-safe:active:scale-[0.98] text-[0.85rem]',
          active ? 'bg-sw-lime font-semibold text-sw-forest' : 'font-medium text-sw-muted',
        )
  const tabIconWrap = (active: boolean) =>
    isPharmacy
      ? cn(
          'flex size-9 items-center justify-center rounded-full transition-colors duration-200',
          active ? 'bg-[#0b3b36] text-white dark:bg-sw-lime dark:text-sw-forest' : 'text-sw-muted',
        )
      : 'contents'

  return (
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
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-current={moreActive ? 'page' : undefined}
              className={tabClass()}
            >
              <span className={tabPillClass(moreActive)}>
                <span className={tabIconWrap(moreActive)}>
                  <Ellipsis className={isPharmacy ? "size-5 shrink-0" : "h-6 w-6 shrink-0"} aria-hidden />
                </span>
                <span className={isPharmacy ? "max-w-full truncate whitespace-nowrap text-center leading-[1.15]" : "max-w-full whitespace-nowrap text-center text-[0.75rem] leading-[1.15]"}>{(() => { const cur = overflow.find((i) => i.key === view); return cur ? shortTabLabel(cur) : t('nav.more') })()}</span>
              </span>
            </button>
          )}
        </div>
      </nav>

      {overflow.length > 0 && (
        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetContent side="bottom" className={cn('max-h-[88dvh] overflow-y-auto border-sw-hairline pb-[env(safe-area-inset-bottom)] [&>button.pressable]:hidden', isPharmacy ? 'rounded-t-[1.5rem] bg-[#f6f2e9] dark:border-[#1d453c] dark:bg-[#0a2620]' : 'rounded-t-sheet bg-sw-cream')}>
          <LocalizedSheetClose />
            <SheetHeader>
              <SheetTitle className="sw-display text-xl font-semibold text-sw-forest">{t('nav.allFeatures')}</SheetTitle>
              <SheetDescription className="text-base text-sw-muted">{t(`role.${session.role}`)}</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              {groups.map((group) => {
                const groupItems = group.items.filter((i) => overflow.includes(i))
                if (groupItems.length === 0) return null
                const heading = groupLabel(t, group)
                return (
                  <section key={group.headingKey ?? heading ?? 'more'} aria-label={heading}>
                    {heading ? <h3 className="mb-2 text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{heading}</h3> : null}
                    <div className="grid grid-cols-3 gap-2">
                      {groupItems.map((item) => {
                const Icon = item.icon
                const active = view === item.key && !item.anchor
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => go(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex min-h-20 flex-col items-center justify-center gap-1.5 border px-1 py-3 text-center text-sm [overflow-wrap:anywhere] leading-snug break-words outline-none transition-[color,background-color,border-color,transform] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.98]',
                      isPharmacy ? 'rounded-2xl text-[12px] font-semibold [&_svg]:[stroke-width:1.5]' : 'rounded-card',
                      active
                        ? isPharmacy
                          ? 'border-transparent bg-[#0b3b36] text-white dark:bg-sw-lime dark:text-sw-forest'
                          : 'border-transparent bg-sw-lime font-semibold text-sw-forest'
                        : isPharmacy
                          ? 'border-transparent bg-white text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.08)] hover:bg-sw-mint dark:bg-[#0e2f28] dark:text-sw-cream dark:shadow-none dark:hover:bg-white/10'
                          : 'border-input bg-sw-card text-sw-ink hover:bg-sw-sage'
                    )}
                  >
                    {isPharmacy ? (
                      <span aria-hidden className={cn('flex size-10 items-center justify-center rounded-[10px]', active ? 'bg-white/15 text-white dark:bg-sw-forest/15 dark:text-sw-forest' : 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime')}>
                        <Icon className="size-5" />
                      </span>
                    ) : (
                      <Icon className="h-6 w-6" aria-hidden />
                    )}
                    <span>{item.label}</span>
                  </button>
                )
                      })}
                    </div>
                  </section>
                )
              })}
            </div>
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}
