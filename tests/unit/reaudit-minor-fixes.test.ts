import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { countOpenQueue, countRegistrationQueue } from '@/lib/admin-attention'
import { shouldShowOrderEta } from '@/lib/order-eta'
import { buildViewPath, parseRoute } from '@/lib/routes'

// Re-audit 2026-12-21 minor fixes — har item ka saboot test.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('1. admin dashboard verify count = verify page count', () => {
  it('grouped registration queue ka yog (2 pharmacy + 1 lab = 3)', () => {
    expect(
      countRegistrationQueue({
        pharmacies: [{}, {}],
        doctors: [],
        labs: [{}],
        delivery: [],
        asha: [],
      }),
    ).toBe(3)
    expect(countRegistrationQueue({ pharmacies: [], doctors: [], labs: [], delivery: [], asha: [] })).toBe(0)
    expect(countRegistrationQueue(null)).toBe(0)
    expect(countRegistrationQueue({ items: [{}] })).toBe(0)
  })

  it('support/licence flat queue sirf open rows gine', () => {
    expect(
      countOpenQueue({ items: [{ status: 'OPEN' }, { status: 'IN_PROGRESS' }, { status: 'RESOLVED' }] }),
    ).toBe(2)
    expect(countOpenQueue({ items: [{ verificationStatus: 'PENDING' }, { verificationStatus: 'APPROVED' }] })).toBe(1)
    expect(countOpenQueue(null)).toBe(0)
  })

  it('dashboard asal endpoints + counters + ring caption use kare', () => {
    const dash = read('src/components/app/admin/dashboard.tsx')
    expect(dash).toContain("api.get<any>('/admin/support/tickets')")
    expect(dash).not.toContain("api.get<any>('/admin/support')")
    expect(dash).toContain('countRegistrationQueue(v.value)')
    expect(dash).toContain("t('admin6.dashboard.registrationsWaiting', { n: waitingRegistrations })")
    // 50% ring bina samjhaye nahi: caption asal approved/total number ke saath.
    expect(dash).toContain("t('admin6.dashboard.approvedShare', { approved: counts.approvedPharmacies, total: pharmacyTotal })")
  })
})

describe('2. Rx-pending order par ETA nahi', () => {
  it('ETA sirf CONFIRMED ke baad ke states me', () => {
    for (const s of ['REQUESTED', 'PHARMACY_RESPONDED', 'PRESCRIPTION_VERIFICATION', 'DELIVERED', 'CANCELLED']) {
      expect(shouldShowOrderEta(s, 60), s).toBe(false)
    }
    for (const s of ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']) {
      expect(shouldShowOrderEta(s, 45), s).toBe(true)
    }
    expect(shouldShowOrderEta('CONFIRMED', null)).toBe(false)
    expect(shouldShowOrderEta('CONFIRMED', 0)).toBe(false)
  })

  it('order create ghada etaMinutes: 60 nahi likhta', () => {
    const create = read('src/app/api/v1/orders/create/route.ts')
    expect(create).not.toContain('etaMinutes: 60')
    expect(create).toContain('etaMinutes: null')
  })

  it('patient screens guard use karein', () => {
    for (const f of [
      'src/components/app/patient/home.tsx',
      'src/components/app/patient/orders.tsx',
      'src/components/app/patient/order-detail.tsx',
      'src/components/app/patient/delivery-tracking.tsx',
    ]) {
      expect(read(f), f).toContain('shouldShowOrderEta(')
    }
  })
})

describe('3. kata nav label nahi', () => {
  it('patient bottom-nav 4 main tab, More nahi (drawer me sab)', () => {
    const nav = read('src/components/app/layout/sidebar.tsx')
    expect(nav).toContain("PATIENT: ['home', 'find-medicine', 'cart', 'orders']")
    expect(nav).toContain('NO More')
  })

  it('admin verify tab chhota label le, poora sidebar me rahe', () => {
    const sidebar = read('src/components/app/layout/sidebar.tsx')
    expect(sidebar).toContain("item.key === 'admin-verify' ? t('nav.short.verify')")
    expect(sidebar).toContain("label: t('pubv2.verifyRegistrations')")
    expect(read('src/lib/i18n/en.ts')).toContain("'nav.short.verify': 'Verify'")
    expect(read('src/lib/i18n/hi.ts')).toContain("'nav.short.verify': 'जाँच'")
  })

  it('ASHA follow-up short label hyphen par nahi kat-ta', () => {
    expect(read('src/lib/i18n/en.ts')).toContain("'asha.nav.followupShort': 'Follow up'")
    expect(read('src/lib/i18n/hi.ts')).toContain("'asha.nav.followupShort': 'फॉलो अप'")
  })
})

describe('4. legal bad-slug sachha 404 + ghadi tareekh nahi', () => {
  it('dynamicParams=false taaki bad slug soft-404 na de', () => {
    const page = read('src/app/(public)/legal/[page]/page.tsx')
    expect(page).toContain('export const dynamicParams = false')
    expect(page).toContain('generateStaticParams')
  })

  it('January 2025 ghadi tareekh gayi, sach likha hai', () => {
    const legal = read('src/components/app/common/legal.tsx')
    expect(legal).not.toContain('January 2025')
    expect(legal).not.toContain('doc.updatedAt')
    expect(legal).toContain("t('legal.versionPending')")
  })
})

describe('5. /delivery/orders asal orders screen, dashboard copy nahi', () => {
  it('route del-orders view par jaye aur wapas bane', () => {
    const parsed = parseRoute('/delivery/orders')
    expect(parsed).toMatchObject({ kind: 'app', view: 'del-orders' })
    expect(buildViewPath('del-orders')).toBe('/delivery/orders')
    expect(parseRoute('/delivery')).toMatchObject({ kind: 'app', view: 'del-dashboard' })
    expect(parseRoute('/delivery/orders/abc')).toMatchObject({ kind: 'app', view: 'del-order-detail' })
  })

  it('orders mode me earnings/AI panel nahi, nav me Orders item hai', () => {
    const views = read('src/components/app/delivery/views.tsx')
    expect(views).toContain('case \'del-orders\': return <DeliveryDashboard mode="orders" />')
    const dash = read('src/components/app/delivery/dashboard.tsx')
    expect(dash).toContain("mode === 'dashboard' ? (")
    expect(dash).toContain("mode === 'orders' ? (")
    const sidebar = read('src/components/app/layout/sidebar.tsx')
    expect(sidebar).toContain("{ key: 'del-orders', label: t('nav.orders'), icon: Package }")
  })
})
