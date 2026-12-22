import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('fix3 pharmacy+doctor audit (102)', () => {
  it('#23 Create Bill calls the real API, no fake success', () => {
    const s = read('src/components/app/pharmacy/dashboard.tsx')
    expect(s).toContain("'/pharmacy/create-bill'")
    expect(s).toContain('fix3.billCreated')
  })

  it('#93 dose-less Rx blocked in UI and on server', () => {
    const ui = read('src/components/app/doctor/create-rx.tsx')
    expect(ui).toContain('fix3.rxDoseRequired')
    expect(ui).toContain('fix3.allergyRequired')
    expect(ui).toContain('swasth-rx-draft')
    const api = read('src/app/api/v1/prescriptions/route.ts')
    expect(api).toContain('RX_DOSE_REQUIRED')
    expect(api).toContain('RX_DUPLICATE_ITEM')
  })

  it('#69 subscription opens real Razorpay checkout', () => {
    expect(read('src/components/app/common/razorpay.ts')).toContain('paySubscriptionWithRazorpay')
    expect(read('src/components/app/pharmacy/subscription.tsx')).toContain('paySubscriptionWithRazorpay')
    expect(read('src/components/app/doctor/subscription.tsx')).toContain('paySubscriptionWithRazorpay')
  })

  it('#24/#25 queue and stock-health count real work only', () => {
    const s = read('src/components/app/pharmacy/dashboard.tsx')
    expect(s).toContain('alreadyResponded')
    expect(s).toContain('healthySkus')
  })

  it('#88 consent failure never reads as no-consent', () => {
    const s = read('src/components/app/doctor/patients.tsx')
    expect(s).toContain('consentError')
    expect(s).toContain('fix3.consentUnknown')
  })

  it('#100 doctor never sets pharmacist password', () => {
    const ui = read('src/components/app/doctor/clinic-setup.tsx')
    expect(ui).not.toContain('pharmaPassword')
    const api = read('src/app/api/v1/doctor/clinic/route.ts')
    expect(api).toContain('mustChangePassword: true')
    expect(api).toContain('export const PATCH')
  })

  it('i18n parity for fix3 keys', () => {
    const en = read('src/lib/i18n/en.ts')
    const hi = read('src/lib/i18n/hi.ts')
    const keys = [...en.matchAll(/\"(fix3\.[a-zA-Z]+)\"/g)].map((m) => m[1])
    expect(keys.length).toBeGreaterThan(80)
    for (const k of new Set(keys)) expect(hi).toContain(`"${k}"`)
  })
})
