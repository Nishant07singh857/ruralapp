import { describe, expect, it } from 'vitest'
import {
  VOICE_NAV_CATALOG,
  resolveVoiceNavigation,
  parseVoiceCommand,
  isSensitiveField,
  isRiskyActionLabel,
  isPaymentActionLabel,
  listenErrorLine,
  voiceHelpLine,
} from '@/lib/voice/commands'
import { VIEW_PATHS } from '@/lib/routes'

// Detail screens need an id: reached by selecting the item on its list
// ("pehla wala kholo"), not by a bare page name.
const DETAIL_VIEWS = [
  'medicine-detail', 'request-detail', 'order-detail', 'consult-room',
  'ph-request-detail', 'ph-order-detail', 'doc-consult-room', 'del-order-detail',
  'asha-household', 'asha-mother', 'asha-child',
]

describe('voice navigation catalog — every page, every role', () => {
  it('covers every non-detail ViewKey exactly', () => {
    const catalogViews = new Set(VOICE_NAV_CATALOG.map((e) => e.view).filter(Boolean))
    for (const view of Object.keys(VIEW_PATHS)) {
      if (DETAIL_VIEWS.includes(view)) continue
      expect(catalogViews.has(view as never), `missing voice page: ${view}`).toBe(true)
    }
  })

  it.each([
    ['mera order kholo', 'PATIENT', 'orders'],
    ['cart kholo', 'PATIENT', 'cart'],
    ['parchi dikhao', 'PATIENT', 'prescriptions'],
    ['family kholo', 'PATIENT', 'family'],
    ['care plan kholo', 'PATIENT', 'care-plan'],
    ['profile kholo', 'PATIENT', 'profile'],
    ['stock kholo', 'PHARMACY_ADMIN', 'ph-inventory'],
    ['requests kholo', 'PHARMACIST', 'ph-requests'],
    ['kamai dikhao', 'PHARMACY_ADMIN', 'ph-earnings'],
    ['customers kholo', 'PHARMACY_ADMIN', 'ph-customers'],
    ['patients kholo', 'DOCTOR', 'doc-patients'],
    ['nayi parchi', 'DOCTOR', 'doc-create-rx'],
    ['clinic kholo', 'DOCTOR', 'doc-clinic-setup'],
    ['lab orders kholo', 'LAB_ADMIN', 'lab-orders'],
    ['tests kholo', 'LAB_ADMIN', 'lab-tests'],
    ['meri delivery kholo', 'DELIVERY_PARTNER', 'del-dashboard'],
    ['users kholo', 'ADMIN', 'admin-users'],
    ['analytics kholo', 'SUPER_ADMIN', 'admin-analytics'],
    ['settlements kholo', 'ADMIN', 'admin-settlements'],
    ['support kholo', 'SUPPORT_AGENT', 'admin-support'],
  ])('%s (%s) -> %s', (spoken, role, view) => {
    const nav = resolveVoiceNavigation(spoken, role)
    expect(nav?.blocked).toBe(false)
    expect(nav?.entry.view).toBe(view)
  })

  it('ambiguous names resolve to the speaker role page', () => {
    expect(resolveVoiceNavigation('orders kholo', 'PATIENT')?.entry.view).toBe('orders')
    expect(resolveVoiceNavigation('orders kholo', 'PHARMACY_ADMIN')?.entry.view).toBe('ph-orders')
    expect(resolveVoiceNavigation('orders kholo', 'ADMIN')?.entry.view).toBe('admin-orders')
    expect(resolveVoiceNavigation('appointments kholo', 'DOCTOR')?.entry.view).toBe('doc-appointments')
    expect(resolveVoiceNavigation('dashboard kholo', 'LAB_ADMIN')?.entry.view).toBe('lab-dashboard')
    expect(resolveVoiceNavigation('lab orders kholo', 'PATIENT')?.entry.view).toBe('lab-orders')
  })

  it('other-role pages are blocked with explanation, never opened', () => {
    const nav = resolveVoiceNavigation('admin users kholo', 'PATIENT')
    expect(nav?.blocked).toBe(true)
    expect(resolveVoiceNavigation('stock kholo', 'PATIENT')?.blocked).toBe(true)
    expect(resolveVoiceNavigation('mera order kholo', null)?.blocked).toBe(true)
    expect(resolveVoiceNavigation('mera order kholo', null)?.path).toBe('/app/orders')
  })

  it('auth/public pages open for guests', () => {
    expect(resolveVoiceNavigation('login kholo', null)?.entry.authView).toBe('login')
    expect(resolveVoiceNavigation('register kholo', null)?.entry.authView).toBe('register')
    expect(resolveVoiceNavigation('help page kholo', null)?.entry.path).toBe('/help')
  })

  it('no page name spoken -> null (caller clarifies)', () => {
    expect(resolveVoiceNavigation('asdf qwer', 'PATIENT')).toBeNull()
    expect(resolveVoiceNavigation('', 'PATIENT')).toBeNull()
  })
})

describe('voice selection / scroll / read commands', () => {
  it.each([
    ['pehla wala kholo', 1],
    ['dusra option select karo', 2],
    ['तीसरा वाला खोलो', 3],
    ['number 4 wala dabao', 4],
    ['aakhri wala kholo', -1],
    ['first one select', 1],
  ])('%s -> ordinal %s', (spoken, index) => {
    expect(parseVoiceCommand(spoken)).toEqual({ kind: 'select-ordinal', index })
  })

  it('named selection', () => {
    expect(parseVoiceCommand('select Apollo Pharmacy')).toEqual({ kind: 'select-name', name: 'apollo pharmacy' })
    expect(parseVoiceCommand('Apollo Pharmacy select karo')).toEqual({ kind: 'select-name', name: 'apollo pharmacy' })
  })

  it('scroll / read / repeat / stop / help / submit', () => {
    expect(parseVoiceCommand('neeche karo')).toEqual({ kind: 'scroll', direction: 'down' })
    expect(parseVoiceCommand('scroll up')).toEqual({ kind: 'scroll', direction: 'up' })
    expect(parseVoiceCommand('page padho')).toEqual({ kind: 'read-page' })
    expect(parseVoiceCommand('form padho')).toEqual({ kind: 'read-form' })
    expect(parseVoiceCommand('phir se bolo')).toEqual({ kind: 'repeat' })
    expect(parseVoiceCommand('chup karo')).toEqual({ kind: 'stop-speaking' })
    expect(parseVoiceCommand('kya bol sakte hain')).toEqual({ kind: 'help' })
    expect(parseVoiceCommand('form bhej do')).toEqual({ kind: 'submit-form' })
  })
})

describe('voice form fill parsing', () => {
  it('hindi field-mein-value-likho', () => {
    expect(parseVoiceCommand('naam mein Ramesh Kumar likho')).toEqual({
      kind: 'fill-form', field: 'naam', value: 'ramesh kumar',
    })
    expect(parseVoiceCommand('शहर में पटना लिखो')).toEqual({
      kind: 'fill-form', field: 'शहर', value: 'पटना',
    })
  })
  it('english fill/write', () => {
    expect(parseVoiceCommand('fill city with Patna')).toEqual({ kind: 'fill-form', field: 'city', value: 'patna' })
    expect(parseVoiceCommand('write Ramesh in name field')).toEqual({ kind: 'fill-form', field: 'name', value: 'ramesh' })
  })
  it('dictation into focused field', () => {
    expect(parseVoiceCommand('yeh likho mera pet dukh raha hai')).toEqual({
      kind: 'dictate', value: 'mera pet dukh raha hai',
    })
  })
})

describe('voice safety gates', () => {
  it('sensitive fields are never voice-filled/read', () => {
    expect(isSensitiveField({ type: 'password', label: 'Password' })).toBe(true)
    expect(isSensitiveField({ label: 'OTP' })).toBe(true)
    expect(isSensitiveField({ label: 'UPI PIN' })).toBe(true)
    expect(isSensitiveField({ autocomplete: 'one-time-code' })).toBe(true)
    expect(isSensitiveField({ autocomplete: 'cc-number' })).toBe(true)
    // Pincode is an address field, not a secret PIN.
    expect(isSensitiveField({ label: 'Pincode' })).toBe(false)
    expect(isSensitiveField({ label: 'Naam', name: 'name' })).toBe(false)
  })

  it('risky actions need confirm; payment is tap-only', () => {
    expect(isRiskyActionLabel('Approve order')).toBe(true)
    expect(isRiskyActionLabel('Delete')).toBe(true)
    expect(isRiskyActionLabel('Cancel order')).toBe(true)
    expect(isRiskyActionLabel('View details')).toBe(false)
    expect(isPaymentActionLabel('Pay now')).toBe(true)
    expect(isPaymentActionLabel('भुगतान करें')).toBe(true)
    expect(isPaymentActionLabel('Place order')).toBe(false)
  })

  it('every listen error has its own spoken line, hi + en', () => {
    for (const err of ['unsupported', 'denied', 'no-speech', 'network', 'aborted', 'unknown'] as const) {
      expect(listenErrorLine(err, 'en').length).toBeGreaterThan(10)
      expect(listenErrorLine(err, 'hi')).toMatch(/[ऀ-ॿ]/)
    }
    expect(listenErrorLine('network', 'en')).not.toBe(listenErrorLine('no-speech', 'en'))
  })

  it('help line is role-specific', () => {
    expect(voiceHelpLine('PATIENT', 'en')).toContain('my orders')
    expect(voiceHelpLine('PHARMACY_ADMIN', 'en')).toContain('stock')
    expect(voiceHelpLine(null, 'hi')).toMatch(/[ऀ-ॿ]/)
  })
})
