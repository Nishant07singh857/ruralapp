'use client'

import * as React from 'react'
import {
  Home, Search, ShoppingBag, LayoutGrid, Store, FileText, Pill, ShoppingCart,
  FlaskConical, Calendar, Users, BookOpen, Stethoscope, Star, ShieldCheck,
  Gift, LifeBuoy, Mic, ScanText, PlusCircle, ClipboardList, Type, Check, Repeat, HeartPulse,
} from 'lucide-react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { PendingDraftsList } from '@/components/app/common/offline-banner'
import { useLargeText } from '@/lib/offline/display-prefs'
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

/**
 * Patient mobile navigation: 4 fixed tabs (Home, Dawai, Orders, More).
 * "More" opens a sheet where EVERY patient feature is reachable — nothing
 * is desktop-only. All targets are >= 48px. Active state comes from the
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
  { key: 'orders', labelKey: 'nav.orders', icon: ShoppingBag },
]

const MORE_ITEMS: NavItem[] = [
  { key: 'request-create', labelKey: 'nav.requestCreate', icon: PlusCircle },
  { key: 'request-list', labelKey: 'nav.requests', icon: ClipboardList },
  { key: 'voice-order', labelKey: 'nav.voice', icon: Mic },
  { key: 'prescriptions', labelKey: 'nav.prescriptions', icon: FileText },
  { key: 'prescription-ocr', labelKey: 'nav.prescriptionOcr', icon: ScanText },
  { key: 'cart', labelKey: 'nav.cart', icon: ShoppingCart },
  { key: 'pharmacies', labelKey: 'nav.pharmacies', icon: Store },
  { key: 'doctors', labelKey: 'nav.doctors', icon: Stethoscope },
  { key: 'appointments', labelKey: 'nav.appointments', icon: Calendar },
  { key: 'labs', labelKey: 'nav.labs', icon: FlaskConical },
  { key: 'lab-orders', labelKey: 'nav.labOrders', icon: ClipboardList },
  { key: 'family', labelKey: 'nav.family', icon: Users },
  { key: 'records', labelKey: 'nav.records', icon: BookOpen },
  { key: 'reviews', labelKey: 'review.title', icon: Star },
  { key: 'consents', labelKey: 'consent.title', icon: ShieldCheck },
  { key: 'refills', labelKey: 'nav.refills', icon: Repeat },
  { key: 'care-plan', labelKey: 'carePlan.title', icon: HeartPulse },
  { key: 'referrals', labelKey: 'nav.referrals', icon: Gift },
  { key: 'support', labelKey: 'nav.support', icon: LifeBuoy },
]

// Views that belong under a tab for active-state purposes (detail screens
// highlight their parent tab; everything else highlights "More").
const TAB_VIEWS: Record<string, ViewKey | undefined> = {
  home: 'home',
  'find-medicine': 'find-medicine',
  'medicine-detail': 'find-medicine',
  orders: 'orders',
  'order-detail': 'orders',
  checkout: 'orders',
}

export function PatientMobileNav() {
  const t = useT()
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)
  const [moreOpen, setMoreOpen] = React.useState(false)
  const largeText = useLargeText()

  const activeTab: ViewKey | 'more' = TAB_VIEWS[view] ?? 'more'

  const go = (key: ViewKey) => {
    setMoreOpen(false)
    setView(key)
  }

  const tabClass = (active: boolean) =>
    cn(
      'relative flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] leading-tight transition-colors',
      active ? 'font-semibold text-primary' : 'text-muted-foreground'
    )

  return (
    <>
      <nav
        aria-label={t('nav.allFeatures')}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid grid-cols-4">
          {TABS.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => go(item.key)}
                aria-current={active ? 'page' : undefined}
                className={tabClass(active)}
              >
                <Icon className="h-6 w-6" aria-hidden />
                <span className="max-w-full truncate">{t(item.labelKey)}</span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-current={activeTab === 'more' ? 'page' : undefined}
            className={tabClass(activeTab === 'more')}
          >
            <LayoutGrid className="h-6 w-6" aria-hidden />
            <span className="max-w-full truncate">{t('nav.more')}</span>
            {cart.length > 0 && (
              <span className="absolute right-1/4 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                {cart.length}
              </span>
            )}
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
          <SheetHeader>
            <SheetTitle>{t('nav.allFeatures')}</SheetTitle>
            <SheetDescription>{t('app.tagline')}</SheetDescription>
          </SheetHeader>

          <div className="grid grid-cols-3 gap-2 px-4 pb-2">
            {MORE_ITEMS.map((item) => {
              const Icon = item.icon
              const active = view === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => go(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-center text-xs leading-tight transition-colors',
                    active
                      ? 'border-primary bg-primary/10 font-semibold text-primary'
                      : 'border-border text-foreground hover:bg-accent'
                  )}
                >
                  <Icon className="h-6 w-6" aria-hidden />
                  <span>{t(item.labelKey)}</span>
                  {item.key === 'cart' && cart.length > 0 && (
                    <span className="absolute right-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                      {cart.length}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="space-y-4 px-4 pb-6 pt-2">
            <button
              type="button"
              onClick={largeText.toggle}
              aria-pressed={largeText.enabled}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border px-4 py-3 text-left text-sm"
            >
              <Type className="h-5 w-5 shrink-0" aria-hidden />
              <span className="flex-1">{t('a11y.largeText')}</span>
              {largeText.enabled && <Check className="h-5 w-5 text-primary" aria-hidden />}
            </button>

            <PendingDraftsList />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
