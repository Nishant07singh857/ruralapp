import { describe, expect, it } from 'vitest'
import { parseVoiceIntent, GENERIC_CONSULT_REQUEST } from '@/lib/voice/intent'
import { speechLocale, SPEECH_LOCALES } from '@/lib/voice/speech'

describe('voice intent parser — Hinglish hero phrases', () => {
  it('hamko bukhar ki dawai chahiye -> generic medicine request (pharmacist judges)', () => {
    const r = parseVoiceIntent('hamko bukhar ki dawai chahiye')
    expect(r.intent).toBe('medicine')
    expect(r.item).toContain('bukhar')
    expect(r.symptomOnly).toBe(false)
  })
  it('paracetamol chahiye', () => {
    const r = parseVoiceIntent('paracetamol chahiye')
    expect(r.intent).toBe('medicine')
    expect(r.item).toContain('paracetamol')
    expect(r.quantity).toBe(1)
  })
  it('sugar test karana hai -> lab-test', () => {
    const r = parseVoiceIntent('sugar test karana hai')
    expect(r.intent).toBe('lab-test')
    expect(r.item).toContain('sugar')
  })
  it('dawai mangao -> medicine, needs clarification (no item)', () => {
    const r = parseVoiceIntent('dawai mangao')
    expect(r.intent).toBe('medicine')
    expect(r.needsClarification).toBe(true)
  })
  it('navigation: ghar / mera order kahan hai', () => {
    expect(parseVoiceIntent('ghar').target).toBe('home')
    const r = parseVoiceIntent('mera order kahan hai')
    expect(r.intent).toBe('navigate')
    expect(r.target).toBe('orders')
  })
  it('doctor / refill / read-aloud', () => {
    expect(parseVoiceIntent('doctor se appointment book karna hai').intent).toBe('doctor')
    expect(parseVoiceIntent('wahi dawai dobara chahiye refill').intent).toBe('refill')
    expect(parseVoiceIntent('padh ke sunao').intent).toBe('read-aloud')
  })
})

describe('symptom safety — never diagnose or prescribe', () => {
  it('bukhar hai -> symptom consult route, no medicine', () => {
    const r = parseVoiceIntent('bukhar hai')
    expect(r.intent).toBe('symptom')
    expect(r.symptomOnly).toBe(true)
  })
  it('pet dard hai / sir dard -> symptom', () => {
    expect(parseVoiceIntent('pet dard hai').intent).toBe('symptom')
    expect(parseVoiceIntent('मुझे बुखार है').intent).toBe('symptom')
  })
  it('generic consult wording is non-diagnostic', () => {
    expect(GENERIC_CONSULT_REQUEST).not.toMatch(/paracetamol|tablet|mg/i)
  })
})

describe('quantity extraction', () => {
  it('digits + unit', () => {
    const r = parseVoiceIntent('paracetamol 2 strip chahiye')
    expect(r.quantity).toBe(2)
    expect(r.quantityExplicit).toBe(true)
    expect(r.item).toContain('paracetamol')
  })
  it('Hindi number word with unit', () => {
    expect(parseVoiceIntent('cetirizine do goli chahiye').quantity).toBe(2)
    expect(parseVoiceIntent('पैरासिटामोल दो गोली चाहिए').quantity).toBe(2)
  })
  it('no quantity defaults to 1, not explicit', () => {
    const r = parseVoiceIntent('ors chahiye')
    expect(r.quantity).toBe(1)
    expect(r.quantityExplicit).toBe(false)
  })
})

describe('confirm / cancel', () => {
  it.each(['haan', 'theek hai', 'हाँ', 'हो', 'হ্যাঁ', 'ஆம்', 'అవును', 'yes'])(
    'confirm: %s', (s) => expect(parseVoiceIntent(s).intent).toBe('confirm'))
  it.each(['nahi', 'nahi chahiye', 'नहीं', 'नाही', 'না', 'இல்லை', 'కాదు', 'cancel'])(
    'cancel: %s', (s) => expect(parseVoiceIntent(s).intent).toBe('cancel'))
  it('haan with a real request is not a bare confirm', () => {
    expect(parseVoiceIntent('haan paracetamol chahiye').intent).toBe('medicine')
  })
})

describe('multilingual fixtures hi/mr/bn/ta/te', () => {
  it('Hindi: मुझे पैरासिटामोल चाहिए', () => {
    const r = parseVoiceIntent('मुझे पैरासिटामोल चाहिए')
    expect(r.intent).toBe('medicine')
    expect(r.item).toContain('पैरासिटामोल')
  })
  it('Hindi lab: शुगर टेस्ट कराना है', () => {
    expect(parseVoiceIntent('शुगर टेस्ट कराना है').intent).toBe('lab-test')
  })
  it('Marathi: मला औषध हवे / रक्त तपासणी', () => {
    expect(parseVoiceIntent('मला पॅरासिटामॉल हवे').intent).toBe('medicine')
    expect(parseVoiceIntent('रक्त तपासणी करायचे आहे').intent).toBe('lab-test')
    expect(parseVoiceIntent('मला ताप आहे').intent).toBe('symptom')
  })
  it('Bengali: আমার প্যারাসিটামল চাই / জ্বর', () => {
    expect(parseVoiceIntent('আমার প্যারাসিটামল চাই').intent).toBe('medicine')
    expect(parseVoiceIntent('আমার জ্বর আছে').intent).toBe('symptom')
    expect(parseVoiceIntent('সুগার পরীক্ষা').intent).toBe('lab-test')
  })
  it('Tamil: பாராசிட்டமால் வேண்டும் / காய்ச்சல்', () => {
    expect(parseVoiceIntent('எனக்கு பாராசிட்டமால் வேண்டும்').intent).toBe('medicine')
    expect(parseVoiceIntent('எனக்கு காய்ச்சல்').intent).toBe('symptom')
  })
  it('Telugu: పారాసిటమాల్ కావాలి / జ్వరం', () => {
    expect(parseVoiceIntent('నాకు పారాసిటమాల్ కావాలి').intent).toBe('medicine')
    expect(parseVoiceIntent('నాకు జ్వరం').intent).toBe('symptom')
    expect(parseVoiceIntent('షుగర్ పరీక్ష').intent).toBe('lab-test')
  })
})

describe('low confidence -> clarification', () => {
  it('empty / gibberish', () => {
    expect(parseVoiceIntent('').needsClarification).toBe(true)
    expect(parseVoiceIntent('asdf qwer').intent).toBe('unknown')
  })
})


describe('emergency red flags — 112 route, never medicine', () => {
  it.each([
    'seene me dard hai', 'chest pain ho raha hai', 'saans nahi aa rahi',
    'woh behosh ho gaya', 'khoon beh raha hai ruk nahi raha',
    'सीने में दर्द है', 'साँस नहीं आ रही', 'ambulance bulao',
    'paracetamol do seene me dard hai',
  ])('emergency: %s', (s) => {
    const r = parseVoiceIntent(s)
    expect(r.intent).toBe('emergency')
    expect(r.symptomOnly).toBe(true)
  })
  it('denial is not an emergency', () => {
    expect(parseVoiceIntent('seene me dard nahi hai').intent).not.toBe('emergency')
  })
  it('ordinary symptom stays symptom', () => {
    expect(parseVoiceIntent('sir dard hai').intent).toBe('symptom')
  })
})

describe('negation — refusal never becomes a request', () => {
  it('dawai nahi chahiye -> cancel, not medicine', () => {
    expect(parseVoiceIntent('dawai nahi chahiye').intent).toBe('cancel')
    expect(parseVoiceIntent('paracetamol nahi chahiye').intent).toBe('cancel')
  })
  it('dawai nahi chahiye doctor dikhao -> doctor', () => {
    expect(parseVoiceIntent('dawai nahi chahiye doctor dikhao').intent).toBe('doctor')
  })
})

describe('language switch by voice (all 13)', () => {
  it.each([
    ['hindi mein bolo', 'hi'], ['english karo', 'en'], ['bhasha marathi', 'mr'],
    ['switch to tamil', 'ta'], ['telugu mein baat karo', 'te'], ['বাংলা', 'bn'],
    ['kannada', 'kn'], ['malayalam mein bolo', 'ml'], ['gujarati karo', 'gu'],
    ['punjabi mein bolo', 'pa'], ['odia karo', 'or'], ['assamese', 'as'], ['urdu mein bolo', 'ur'],
  ])('%s -> %s', (spoken, code) => {
    const r = parseVoiceIntent(spoken)
    expect(r.intent).toBe('navigate')
    expect(r.target).toBe('language')
    expect(r.language).toBe(code)
  })
  it('health request in a language is not a switch', () => {
    expect(parseVoiceIntent('hindi mein paracetamol chahiye').intent).toBe('medicine')
  })
})

describe('back is history-back, not home', () => {
  it.each(['wapas jao', 'back', 'पीछे जाओ'])('%s -> back', (s) => {
    expect(parseVoiceIntent(s).intent).toBe('back')
  })
  it('ghar still opens home', () => {
    expect(parseVoiceIntent('ghar kholo').target).toBe('home')
  })
})

describe('speech locale map (all 13)', () => {
  it('maps every required language, falls back to hi-IN', () => {
    for (const [lang, locale] of Object.entries(SPEECH_LOCALES)) {
      expect(speechLocale(lang)).toBe(locale)
    }
    expect(Object.keys(SPEECH_LOCALES)).toHaveLength(13)
    expect(speechLocale('xx')).toBe('hi-IN')
    expect(speechLocale(null)).toBe('hi-IN')
    expect(speechLocale('hi-IN')).toBe('hi-IN')
  })
})
