import { describe, expect, it, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

// Minimal Storage stub for the draft helpers (node environment).
class FakeStorage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  getItem(k: string) { return this.map.get(k) ?? null }
  setItem(k: string, v: string) { this.map.set(k, v) }
  removeItem(k: string) { this.map.delete(k) }
  key(i: number) { return [...this.map.keys()][i] ?? null }
}

describe('pharmacy v5 honesty-list fixes', () => {
  beforeEach(() => {
    ;(globalThis as any).window = {
      localStorage: new FakeStorage(),
      sessionStorage: new FakeStorage(),
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }
  })

  it('draft save/load/clear round-trips and expires', async () => {
    const { saveDraft, loadDraft, clearDraft } = await import(
      '@/components/app/pharmacy/pharmacy-utils'
    )
    saveDraft('local', 'inventory-add:p1', { medicineId: 'm1', quantity: '5' })
    expect(loadDraft('local', 'inventory-add:p1', 60_000)).toEqual({
      medicineId: 'm1',
      quantity: '5',
    })
    // Expired draft is dropped, not restored.
    expect(loadDraft('local', 'inventory-add:p1', -1)).toBeNull()
    saveDraft('session', 'assisted-order', { phone: '9876543210' })
    clearDraft('session', 'assisted-order')
    expect(loadDraft('session', 'assisted-order', 60_000)).toBeNull()
  })

  it('assisted draft never stores OTP; drafts wipe on logout', () => {
    const assisted = read('src/components/app/pharmacy/assisted-order.tsx')
    const draftType = assisted.match(/interface AssistedDraft \{[^}]+\}/)?.[0] ?? ''
    expect(draftType).not.toContain('otp')
    expect(assisted).toContain("loadDraft<AssistedDraft>('session'")
    const session = read('src/lib/client-session.ts')
    expect(session).toContain("'swasth-ph-draft:'")
  })

  it('cold-chain release/discard confirm before deciding', () => {
    const s = read('src/components/app/pharmacy/cold-chain.tsx')
    expect(s).toContain('useConfirm')
    expect(s).toContain('pharmv8.coldChainDiscardConfirm')
    expect(s).toContain('destructive: action ===')
    // Confirm happens before the decision POST.
    expect(s.indexOf('await confirm(')).toBeLessThan(
      s.indexOf('/decision`, { action, rationale: why }'),
    )
  })

  it('expired subscription has a renew path; stale ACTIVE expires server-side', () => {
    const ui = read('src/components/app/pharmacy/subscription.tsx')
    expect(ui).toContain('expiredPlan')
    expect(ui).toContain('pharmv8.subRenew')
    const api = read('src/app/api/v1/subscriptions/route.ts')
    expect(api).toContain("data: { status: 'EXPIRED', autoRenew: false }")
  })

  it('dashboard search covers orders, requests, inventory, customers', () => {
    const s = read('src/components/app/pharmacy/dashboard.tsx')
    for (const name of ['searchOrders', 'searchRequests', 'searchInventory', 'searchCustomers']) {
      expect(s).toContain(name)
    }
    expect(s).toContain("setView('ph-inventory')")
    expect(s).toContain("setView('ph-customers')")
  })

  it('settings has language + large-text; hit area is invisible-only', () => {
    const settings = read('src/components/app/pharmacy/settings.tsx')
    expect(settings).toContain('LanguageMenu')
    expect(settings).toContain('writePhLargeText')
    const css = read('src/components/app/pharmacy/pharmacy.css')
    expect(css).toContain('.ph-hit::after')
    expect(css).toContain('.ph-large-text .ph-sec')
    // Visual pill height unchanged (exact reference size).
    expect(css).toContain('min-height: 36px !important')
  })

  it('every pharmacy action handler uses the in-flight guard', () => {
    for (const f of [
      'assisted-order', 'inventory-add', 'inventory-import', 'orders',
      'order-detail', 'request-detail', 'inventory', 'cold-chain',
      'subscription', 'forecast', 'dashboard',
    ]) {
      const s = read(`src/components/app/pharmacy/${f}.tsx`)
      expect(s, f).toContain('useInFlightGuard')
      expect(s, f).toContain('guard.acquire(')
    }
  })
})
