'use client'

import * as React from 'react'
import {
  Home,
  Search,
  ShoppingBag,
  LayoutGrid,
  FileText,
  ShoppingCart,
  FlaskConical,
  Calendar,
  Users,
  Stethoscope,
  LifeBuoy,
  PlusCircle,
  Type,
  Check,
  Repeat,
  Star,
  Gift,
  HeartHandshake,
  UserCircle,
  MessageCircle,
  BookOpen,
  ShieldCheck,
  Store,
  Mic,
  IdCard,
  Umbrella,
} from 'lucide-react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedSheetClose } from '@/components/app/common/confirm-dialog'
import { PendingDraftsList } from '@/components/app/common/offline-banner'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { Globe } from 'lucide-react'
import { useLargeText } from '@/lib/offline/display-prefs'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

/**
 * Patient mobile navigation: 4 fixed tabs (Home, Dawai, Orders, More).
 * "More" opens a sheet with the core patient tasks, grouped
 * Care / Account / Help; secondary features are reached
 * contextually, never deleted.
 * All targets are >= 48px. Active state comes from the
 * store view (this app is view-routed, not URL-routed, for patient screens).
 * Mounted via MobileNav in layout/sidebar.tsx for patient/family roles.
 */

interface NavItem {
  key: ViewKey
  labelKey: string
  icon: React.ComponentType<{ className?: string }>
}

const TABS: NavItem[] = [
  { key: 'home', labelKey: 'nav.home', icon: Home },
  { key: 'find-medicine', labelKey: 'nav.dawai', icon: Search },
  { key: 'cart', labelKey: 'nav.cart', icon: ShoppingCart },
  { key: 'orders', labelKey: 'nav.orders', icon: ShoppingBag },
]

// Anti-bloat gate (2026-12-12 feature research): More holds ONLY the
// tasks a patient actually comes for. Everything else stays in the app
// (one app, all roles) but is reached contextually, not from a 19-item
// wall: voice = header mic entry, prescription OCR = inside
// Prescriptions, pharmacies = inside Dawai search, lab orders = inside
// Labs, requests = after Ask-for-Medicine, records/consents/reviews/
// referrals/care-plan = contextual or assisted entry (routes unchanged).
// Hick's law: 13 flat tiles force a full scan every time. Three
// labelled groups (Care / Account / Help) cut the choice to
// group-then-item; every item stays reachable, order inside each
// group follows how often a patient reaches for it.
const MORE_GROUPS: { headingKey: string; items: NavItem[] }[] = [
  {
    headingKey: 'nav.moreGroup.care',
    items: [
      { key: 'request-create', labelKey: 'nav.requestCreate', icon: PlusCircle },
      { key: 'prescriptions', labelKey: 'nav.prescriptions', icon: FileText },
      { key: 'doctors', labelKey: 'nav.doctors', icon: Stethoscope },
      { key: 'appointments', labelKey: 'nav.appointments', icon: Calendar },
      { key: 'labs', labelKey: 'nav.labs', icon: FlaskConical },
      { key: 'lab-orders', labelKey: 'nav.labOrders', icon: FlaskConical },
      { key: 'pharmacies', labelKey: 'nav.pharmacies', icon: Store },
      { key: 'request-list', labelKey: 'nav.requests', icon: MessageCircle },
      { key: 'voice-order', labelKey: 'nav.voice', icon: Mic },
      { key: 'refills', labelKey: 'nav.refills', icon: Repeat },
      { key: 'care-plan', labelKey: 'nav.carePlan', icon: HeartHandshake },
    ],
  },
  {
    headingKey: 'nav.moreGroup.account',
    items: [
      { key: 'profile', labelKey: 'nav.profile', icon: UserCircle },
      { key: 'family', labelKey: 'nav.family', icon: Users },
      { key: 'records', labelKey: 'nav.records', icon: BookOpen },
      { key: 'consents', labelKey: 'nav.consents', icon: ShieldCheck },
      { key: 'abha', labelKey: 'nav.abha', icon: IdCard },
      { key: 'insurance', labelKey: 'nav.insurance', icon: Umbrella },
      { key: 'referrals', labelKey: 'nav.referrals', icon: Gift },
    ],
  },
  {
    headingKey: 'nav.moreGroup.help',
    items: [
      { key: 'support', labelKey: 'nav.support', icon: LifeBuoy },
      { key: 'reviews', labelKey: 'nav.reviews', icon: Star },
    ],
  },
]

// Views that belong under a tab for active-state purposes (detail screens
// highlight their parent tab; everything else highlights "More").
const TAB_VIEWS: Record<string, ViewKey | undefined> = {
  home: 'home',
  'find-medicine': 'find-medicine',
  'medicine-detail': 'find-medicine',
  orders: 'orders',
  'order-detail': 'orders',
  checkout: 'cart',
  cart: 'cart',
}

export function PatientMobileNav() {
  const t = useT()
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const setChatOpen = useAppStore((s) => s.setChatOpen)
  const cart = useAppStore((s) => s.cart)
  const [moreOpen, setMoreOpen] = React.useState(false)
  const largeText = useLargeText()

  const activeTab: ViewKey | 'more' = TAB_VIEWS[view] ?? 'more'

  const go = (key: ViewKey) => {
    setMoreOpen(false)
    setView(key)
  }

  const tabClass = () =>
    'relative flex min-h-16 items-center justify-center px-1 py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50'
  const tabPillClass = (active: boolean) =>
    cn(
      'flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[0.85rem] tracking-tight leading-snug transition-[color,background-color,transform] motion-safe:active:scale-95',
      active ? 'bg-sw-lime font-semibold text-sw-forest' : 'text-sw-muted'
    )

  return (
    <>
      <nav
        aria-label={t('nav.allFeatures')}
        className="fixed inset-x-2 bottom-3 z-30 rounded-full min-[360px]:inset-x-3 border border-sw-hairline bg-white/85 shadow-[var(--shadow-float)] dark:bg-[#0d2f2a]/92 backdrop-blur-xl min-[600px]:hidden"
        style={{ marginBottom: 'env(safe-area-inset-bottom)', marginLeft: 'env(safe-area-inset-left)', marginRight: 'env(safe-area-inset-right)' }}
      >
        <div className="grid grid-cols-5">
          {TABS.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => go(item.key)}
                aria-current={active ? 'page' : undefined}
                aria-label={item.key === 'cart' && cart.length > 0 ? t('nav.cartCount', { count: cart.length }) : undefined}
                className={tabClass()}
              >
                <span className={tabPillClass(active)}>
                  <Icon className="h-6 w-6" aria-hidden />
                  <span className="max-w-full whitespace-nowrap text-center text-[0.75rem] leading-[1.15]">{t(item.labelKey)}</span>
                </span>
                {item.key === 'cart' && cart.length > 0 && (
                  <span aria-hidden className="absolute end-1/4 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-forest px-1 text-sm font-semibold text-sw-lime">
                    {cart.length}
                  </span>
                )}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-label={cart.length > 0 ? t('nav.moreCount', { count: cart.length }) : undefined}
            aria-current={activeTab === 'more' ? 'page' : undefined}
            className={tabClass()}
          >
            <span className={tabPillClass(activeTab === 'more')}>
              <LayoutGrid className="h-6 w-6" aria-hidden />
              <span className="max-w-full whitespace-nowrap text-center text-[0.75rem] leading-[1.15]">{t('nav.more')}</span>
            </span>
            {cart.length > 0 && (
              <span className="absolute end-1/4 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-forest px-1 text-sm font-semibold text-sw-lime">
                {cart.length}
              </span>
            )}
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto rounded-t-sheet border-sw-hairline bg-sw-cream pb-[env(safe-area-inset-bottom)] [&>button.pressable]:hidden">
          <LocalizedSheetClose />
          <span aria-hidden className="mx-auto mt-2.5 h-1.5 w-12 shrink-0 rounded-full bg-sw-olive/40" />
          <SheetHeader>
            <SheetTitle className="sw-display text-xl font-semibold text-sw-forest">{t('nav.allFeatures')}</SheetTitle>
            <SheetDescription className="text-base text-sw-muted">{t('app.tagline')}</SheetDescription>
          </SheetHeader>

          {/* Language reachable on patient phones without digging into
              Profile (panel audit 2026-12-25). Top of sheet so the
              menu opens downward over the tiles, never clipped. */}
          <div className="mx-4 flex min-h-14 items-center gap-3 rounded-full border border-sw-hairline bg-sw-card px-5 py-2 text-base text-sw-ink">
            <Globe className="h-5 w-5 shrink-0" aria-hidden />
            <span className="flex-1">{t('profile.language')}</span>
            <LanguageMenu />
          </div>

          {MORE_GROUPS.map((group) => (
            <section key={group.headingKey} aria-label={t(group.headingKey)} className="px-4 pb-2">
              <h3 className="flex items-center gap-1.5 pb-2 pt-3 text-sm font-bold uppercase tracking-[0.14em] text-sw-forest">
                <span aria-hidden className="text-base leading-none text-sw-olive">✦</span>
                {t(group.headingKey)}
              </h3>
              <div className="grid grid-cols-3 gap-2 min-[600px]:grid-cols-4">
            {group.items.map((item) => {
              const Icon = item.icon
              const active = view === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => go(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-card border px-1 py-3 text-center text-sm [overflow-wrap:anywhere] leading-snug break-words outline-none transition-[color,background-color,border-color,transform] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.98]',
                    active
                      ? 'border-transparent bg-sw-lime font-semibold text-sw-forest'
                      : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'
                  )}
                >
                  <Icon className="h-6 w-6" aria-hidden />
                  <span>{t(item.labelKey)}</span>
                  {item.key === 'cart' && cart.length > 0 && (
                    <span className="absolute end-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-forest px-1 text-sm font-semibold text-sw-lime">
                      {cart.length}
                    </span>
                  )}
                </button>
              )
            })}
              </div>
            </section>
          ))}

          <div className="space-y-4 px-4 pb-6 pt-2">
            <button
              type="button"
              onClick={() => { setMoreOpen(false); setChatOpen(true) }}
              className="flex min-h-14 w-full items-center gap-3 rounded-full border border-sw-hairline bg-sw-card px-5 py-3 text-start text-base text-sw-ink outline-none transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
            >
              <MessageCircle className="h-5 w-5 shrink-0" aria-hidden />
              <span className="flex-1">{t('chat.title')}</span>
            </button>
            <button
              type="button"
              onClick={largeText.toggle}
              aria-pressed={largeText.enabled}
              className="flex min-h-14 w-full items-center gap-3 rounded-full border border-sw-hairline bg-sw-card px-5 py-3 text-start text-base text-sw-ink outline-none transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
            >
              <Type className="h-5 w-5 shrink-0" aria-hidden />
              <span className="flex-1">{t('a11y.largeText')}</span>
              {largeText.enabled && <Check className="h-5 w-5 text-sw-olive" aria-hidden />}
            </button>

            <PendingDraftsList />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
