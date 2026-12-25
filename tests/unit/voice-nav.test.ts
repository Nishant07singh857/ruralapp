import { describe, expect, it } from 'vitest'
import { parseVoiceNav, medicineSearchHref } from '@/lib/voice-nav'

// Voice navigation is patient-section only: public site + /app patient
// panel. "Jo bolo, turant vo khole" — every phrase below must resolve to
// the page it names, immediately, in Hindi / English / Hinglish.

const href = (raw: string, surface: 'public' | 'patient' = 'public') => {
  const r = parseVoiceNav(raw, surface)
  return r.kind === 'navigate' ? r.href : r.kind
}

describe('voice-nav — public pages open by voice', () => {
  it.each([
    ['dawai', '/medicines'],
    ['dawai kholo', '/medicines'],
    ['दवाई खोलो', '/medicines'],
    ['medicines', '/medicines'],
    ['doctor', '/doctors'],
    ['doctor dikhao', '/doctors'],
    ['डॉक्टर', '/doctors'],
    ['lab test', '/labs'],
    ['lab test kholo', '/labs'],
    ['लैब टेस्ट', '/labs'],
    ['pharmacy', '/pharmacies'],
    ['dukan kholo', '/pharmacies'],
    ['दुकान', '/pharmacies'],
    ['login', '/login'],
    ['login karo', '/login'],
    ['लॉगिन करो', '/login'],
    ['register', '/register'],
    ['naya account banao', '/register'],
    ['help', '/help'],
    ['madad', '/help'],
    ['मदद', '/help'],
    ['ghar', '/'],
    ['home page kholo', '/'],
    ['घर खोलो', '/'],
  ])('%s -> %s', (raw, expected) => {
    expect(href(raw)).toBe(expected)
  })

  it('patient-only pages send guests to login with ?next=', () => {
    for (const [raw, next] of [
      ['cart kholo', '/app/cart'],
      ['mera order kahan hai', '/app/orders'],
      ['parchi dikhao', '/app/prescriptions'],
      ['profile', '/app/profile'],
    ] as const) {
      const r = parseVoiceNav(raw, 'public')
      expect(r.kind).toBe('navigate')
      if (r.kind === 'navigate') {
        expect(r.href).toBe(`/login?next=${encodeURIComponent(next)}`)
        expect(r.needsLogin).toBe(true)
      }
    }
  })
})

describe('voice-nav — patient panel pages open by voice', () => {
  it.each([
    ['dawai', '/app/medicines'],
    ['doctor kholo', '/app/doctors'],
    ['lab test', '/app/labs'],
    ['pharmacy', '/app/pharmacies'],
    ['ghar', '/app'],
    ['cart', '/app/cart'],
    ['tokri kholo', '/app/cart'],
    ['टोकरी', '/app/cart'],
    ['mera order', '/app/orders'],
    ['my orders', '/app/orders'],
    ['मेरा ऑर्डर', '/app/orders'],
    ['prescription', '/app/prescriptions'],
    ['parchi', '/app/prescriptions'],
    ['पर्ची खोलो', '/app/prescriptions'],
    ['profile kholo', '/app/profile'],
    ['meri appointment', '/app/appointments'],
    ['meri report', '/app/records'],
    ['madad', '/app/support'],
    ['bolkar order', '/app/voice-order'],
  ])('%s -> %s', (raw, expected) => {
    expect(href(raw, 'patient')).toBe(expected)
  })
})

describe('voice-nav — medicine search intent', () => {
  it.each([
    ['paracetamol dhundo', 'public', '/medicines/all?q=paracetamol'],
    ['paracetamol search karo', 'public', '/medicines/all?q=paracetamol'],
    ['search paracetamol', 'public', '/medicines/all?q=paracetamol'],
    ['crocin khojo', 'public', '/medicines/all?q=crocin'],
    ['dawai mein paracetamol dhundo', 'public', '/medicines/all?q=paracetamol'],
    ['पैरासिटामोल ढूँढो', 'public', `/medicines/all?q=${encodeURIComponent('पैरासिटामोल')}`],
    ['paracetamol dikhao', 'public', '/medicines/all?q=paracetamol'],
    ['paracetamol dhundo', 'patient', '/app/medicines?query=paracetamol'],
    ['cetirizine search karo', 'patient', '/app/medicines?query=cetirizine'],
  ] as const)('%s (%s) -> %s', (raw, surface, expected) => {
    const r = parseVoiceNav(raw, surface)
    expect(r.kind).toBe('navigate')
    if (r.kind === 'navigate') {
      expect(r.href).toBe(expected)
      expect(r.query).toBeTruthy()
    }
  })

  it('bare search verb opens the medicines page, not an empty search', () => {
    expect(href('dhundo')).toBe('/medicines')
    expect(href('dawai dhundo')).toBe('/medicines')
  })

  it('search href uses the param each surface actually honours', () => {
    expect(medicineSearchHref('dolo 650', 'public')).toBe('/medicines/all?q=dolo%20650')
    expect(medicineSearchHref('dolo 650', 'patient')).toBe('/app/medicines?query=dolo%20650')
  })
})

describe('voice-nav — medicine ask never auto-orders', () => {
  it('guest "paracetamol chahiye" lands on catalogue search', () => {
    expect(href('paracetamol chahiye')).toBe('/medicines/all?q=paracetamol')
    expect(href('crocin order karo')).toBe('/medicines/all?q=crocin')
  })

  it('patient "paracetamol chahiye" opens voice-order (readback-confirm flow)', () => {
    const r = parseVoiceNav('paracetamol chahiye', 'patient')
    expect(r.kind).toBe('navigate')
    if (r.kind === 'navigate') {
      expect(r.href).toBe('/app/voice-order')
      expect(r.query).toBe('paracetamol')
    }
  })

  it.each([
    ['order kar do', 'patient', '/app/cart'],
    ['order place karo', 'patient', '/app/cart'],
    ['payment karo', 'patient', '/app/checkout'],
    ['checkout', 'patient', '/app/checkout'],
    ['order cancel karo', 'patient', '/app/orders'],
    ['payment karo', 'public', `/login?next=${encodeURIComponent('/app/checkout')}`],
  ] as const)('sensitive "%s" only opens the page', (raw, surface, expected) => {
    const r = parseVoiceNav(raw, surface)
    expect(r.kind).toBe('navigate')
    if (r.kind === 'navigate') {
      expect(r.href).toBe(expected)
      expect(r.sensitive).toBe(true)
    }
  })

  it('"mera order kahan hai" is navigation, never order placement', () => {
    const r = parseVoiceNav('mera order kahan hai', 'patient')
    expect(r.kind).toBe('navigate')
    if (r.kind === 'navigate') expect(r.sensitive).toBeFalsy()
  })
})

describe('voice-nav — safety and fallbacks', () => {
  it('emergency phrases never become a page', () => {
    expect(parseVoiceNav('seene me dard hai', 'public').kind).toBe('emergency')
    expect(parseVoiceNav('सीने में दर्द है', 'patient').kind).toBe('emergency')
    expect(parseVoiceNav('saans nahi aa rahi', 'patient').kind).toBe('emergency')
  })

  it('symptom alone is not a medicine recommendation', () => {
    expect(parseVoiceNav('bukhar hai', 'public').kind).toBe('unknown')
    expect(parseVoiceNav('bukhar hai', 'patient').kind).toBe('unknown')
  })

  it('back goes back', () => {
    expect(parseVoiceNav('wapas jao', 'patient').kind).toBe('back')
    expect(parseVoiceNav('back', 'public').kind).toBe('back')
  })

  it('gibberish and empty input are unknown (UI shows examples + typed fallback)', () => {
    expect(parseVoiceNav('', 'public').kind).toBe('unknown')
    expect(parseVoiceNav('xyzzy plover', 'patient').kind).toBe('unknown')
  })

  it('non-patient role pages are not in this parser at all', () => {
    // Pharmacy/doctor/lab/admin destinations belong to their existing
    // voice components; voice-nav must not open them.
    for (const raw of ['stock kholo', 'users kholo', 'kamai dikhao', 'admin dashboard']) {
      const r = parseVoiceNav(raw, 'patient')
      if (r.kind === 'navigate') {
        expect(r.href.startsWith('/app')).toBe(true)
      }
    }
  })
})

describe('voice-nav lazy shell (P2 perf: engine off public first load)', () => {
  it('shell statically imports no engine code; panel is dynamic-imported on tap', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const shell = readFileSync(
      join(process.cwd(), 'src/components/app/common/voice-nav.tsx'), 'utf8',
    )
    // Type-only imports are erased; value imports of the parser /
    // intent / commands / speech would put the engine back into
    // public first load.
    for (const mod of ['@/lib/voice-nav', '@/lib/voice/intent', '@/lib/voice/commands', '@/lib/voice/speech']) {
      const valueImport = new RegExp(`^import (?!type )[^\\n]*from '${mod.replace(/\//g, '\\/')}'`, 'm')
      expect(shell, mod).not.toMatch(valueImport)
    }
    expect(shell).toContain("import('./voice-nav-panel')")
    const panel = readFileSync(
      join(process.cwd(), 'src/components/app/common/voice-nav-panel.tsx'), 'utf8',
    )
    expect(panel).toContain('parseVoiceNav')
    // Reply-language disclosure for mr/bn/ta (replies hi/en).
    expect(panel).toContain("lang === 'mr'")
    expect(panel).toContain("lang === 'bn'")
    expect(panel).toContain("lang === 'ta'")
  })
})
