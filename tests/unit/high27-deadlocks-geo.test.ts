import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('HIGH27 doctor first-Rx: OTP patient link, no enumeration', () => {
  const src = read('src/app/api/v1/doctor/patient-link/route.ts')
  it('generic response, config check before lookup, no pre-OTP reveal', () => {
    expect(src).toContain('If this number belongs to a patient')
    expect(src.indexOf('OTP_DELIVERY_NOT_CONFIGURED'))
      .toBeLessThan(src.indexOf('const user = await findPatientUser()'))
    // patientId/name only returned after verify-otp succeeds
    expect(src.indexOf('verifyOtp(otp, user.otpHash)'))
      .toBeLessThan(src.indexOf('patientName: user.name'))
  })
  it('OTP is doctor-bound and creates CONSULT consent', () => {
    expect(src).toContain('doctor_rx_link:${doctor.id}')
    expect(src).toContain("scope: 'CONSULT'")
    expect(src).toContain('licenceBlockReason(doctor')
    expect(src).toContain('failClosed: true')
  })
  it('create-rx UI offers link flow + appointment patients', () => {
    const ui = read('src/components/app/doctor/create-rx.tsx')
    expect(ui).toContain("'/doctor/patient-link'")
    expect(ui).toContain("api.get<{ items: any[] }>('/appointments')")
  })
})

describe('HIGH27 lab QA reachable + amendment cannot bypass QC', () => {
  it('per-order QA tools mount from the orders queue', () => {
    const orders = read('src/components/app/lab/orders.tsx')
    expect(orders).toContain('<LabQa orderId={o.id} orderOnly />')
    const qa = read('src/components/app/lab/qa.tsx')
    expect(qa).toContain('orderOnly')
    expect(qa).toContain('/sample-rejection')
    expect(qa).toContain('/amendments')
    expect(qa).toContain('/release-check')
  })
  it('amendment and re-upload both pass the QC gate', () => {
    const amend = read('src/app/api/v1/lab/qa/orders/[id]/amendments/route.ts')
    expect(amend).toContain('qcReleaseGate')
    expect(amend).toContain("process.env.LAB_QC_REQUIRED !== 'false'")
    const report = read('src/app/api/v1/lab-orders/[id]/report/route.ts')
    expect(report).toContain('qcReleaseGate')
  })
})

describe('HIGH27 pharmacy Rx fetch error surfaces and blocks Accept', () => {
  const src = read('src/components/app/pharmacy/order-detail.tsx')
  it('error is stored and rendered, not swallowed', () => {
    expect(src).toContain('setRxError')
    expect(src).toContain("t('pro3.pharm.rxLoadErrorTitle')")
    expect(src).not.toMatch(/catch \{\s*setPrescription\(null\)\s*\}/)
  })
  it('Accept disabled and guarded while Rx unverifiable', () => {
    expect(src).toContain('rxBlocksAccept')
    expect(src).toContain('disabled={acting || rxBlocksAccept}')
    expect(src).toContain("nextStatus === 'CONFIRMED' && order?.prescriptionId")
  })
})

describe('HIGH27 no silent Delhi geolocation fallback', () => {
  const files = [
    'src/components/app/patient/find-medicine.tsx',
    'src/components/app/patient/request-create.tsx',
    'src/components/app/patient/voice-hero.tsx',
  ]
  it.each(files)('%s has no default coordinates and asks instead', (f) => {
    const src = read(f)
    expect(src).not.toContain('28.6139')
    expect(src).not.toContain('77.209')
    expect(src).not.toContain('DEFAULT_LAT')
    expect(src).toContain('geo.locationNeeded')
  })
  it('request-create cannot submit without real coords or a real PIN', () => {
    const src = read(files[1])
    expect(src).toContain('if (!coords && !pinOk)')
    expect(src).not.toContain('28.6139')
  })
  it('voice flow does not post without real coords', () => {
    const src = read(files[2])
    expect(src).toContain('if (!coords)')
    expect(src.indexOf('if (!coords)'))
      .toBeLessThan(src.indexOf("api.post<{ request: { id: string } }>('/medicine-requests'"))
  })
})
