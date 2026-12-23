// Server message templates (audit D-5 / P2 Batch C): hi/en/mr/bn/ta
// coverage, honest English fallback labelling for the other UI
// languages, and variable substitution in every language.
import { afterEach, describe, expect, it } from 'vitest'
import { resolveSmsTemplateId } from '@/lib/messaging/providers'
import {
  MESSAGE_TEMPLATES,
  MESSAGING_LANGS,
  isMessagingLang,
  orderedTemplateVars,
  renderTemplate,
  resolveMessagingLang,
  toMessagingLang,
  type MessageTemplateName,
} from '@/lib/messaging/templates'

const NAMES = Object.keys(MESSAGE_TEMPLATES) as MessageTemplateName[]
const VARS = { otp: '123456', orderId: 'ORD-1', pharmacyName: 'CareWell', expiryDate: '2027-01-31' }

// Script ranges: Devanagari (hi/mr), Bengali (bn), Tamil (ta).
const SCRIPT: Record<string, RegExp> = {
  hi: /[ऀ-ॿ]/,
  mr: /[ऀ-ॿ]/,
  bn: /[ঀ-৿]/,
  ta: /[஀-௿]/,
}

describe('messaging templates language coverage', () => {
  it('every template renders in every supported language with vars substituted', () => {
    for (const name of NAMES) {
      for (const lang of MESSAGING_LANGS) {
        const body = renderTemplate(name, lang, VARS)
        expect(body, `${name}/${lang}`).toContain('Swasth')
        expect(body, `${name}/${lang} leftover placeholder`).not.toMatch(/\{\w+\}/)
        expect(body, `${name}/${lang} undefined`).not.toContain('undefined')
        for (const v of MESSAGE_TEMPLATES[name].vars) {
          expect(body, `${name}/${lang} var ${v}`).toContain(String(VARS[v as keyof typeof VARS]))
        }
        if (SCRIPT[lang]) expect(body, `${name}/${lang} script`).toMatch(SCRIPT[lang])
      }
    }
  })

  it('mr/bn/ta copy is real translation, not English or Hindi pasted in', () => {
    for (const name of NAMES) {
      const def = MESSAGE_TEMPLATES[name]
      expect(def.mr).not.toBe(def.en)
      expect(def.bn).not.toBe(def.en)
      expect(def.ta).not.toBe(def.en)
      expect(def.bn).not.toBe(def.mr)
      expect(def.ta).not.toBe(def.mr)
    }
  })

  it('hi/en originals unchanged (DLT-registered copy must not drift)', () => {
    expect(renderTemplate('otp', 'hi', VARS)).toBe(
      'Swasth: आपका OTP 123456 है। यह 5 मिनट तक मान्य है। किसी के साथ साझा न करें।',
    )
    expect(renderTemplate('otp', 'en', VARS)).toBe(
      'Swasth: Your OTP is 123456. Valid for 5 minutes. Do not share it with anyone.',
    )
  })

  it('missing vars render empty, never "undefined", in new languages too', () => {
    expect(renderTemplate('order_confirmed', 'ta', {})).not.toContain('undefined')
    expect(renderTemplate('licence_expiry', 'bn', {})).not.toMatch(/\{\w+\}/)
  })

  it('orderedTemplateVars keeps provider body_1/body_2 order', () => {
    expect(orderedTemplateVars('order_confirmed', VARS)).toEqual(['ORD-1', 'CareWell'])
    expect(orderedTemplateVars('licence_expiry', {})).toEqual(['', ''])
  })
})

describe('honest fallback labelling', () => {
  it('supported languages resolve to themselves, case-insensitively', () => {
    for (const lang of MESSAGING_LANGS) {
      expect(resolveMessagingLang(lang)).toEqual({ lang, requested: lang, fellBack: false })
      expect(toMessagingLang(lang.toUpperCase())).toBe(lang)
      expect(isMessagingLang(lang)).toBe(true)
    }
  })

  it('unsupported UI languages fall back to English AND say so', () => {
    for (const lang of ['te', 'kn', 'ml', 'gu', 'pa', 'or', 'as', 'ur']) {
      expect(resolveMessagingLang(lang), lang).toEqual({ lang: 'en', requested: lang, fellBack: true })
      expect(renderTemplate('otp', lang, VARS)).toBe(renderTemplate('otp', 'en', VARS))
    }
  })

  it('unknown/absent language is the documented English default, not a fallback', () => {
    expect(resolveMessagingLang(null)).toEqual({ lang: 'en', requested: null, fellBack: false })
    expect(resolveMessagingLang(undefined).fellBack).toBe(false)
    expect(resolveMessagingLang('').fellBack).toBe(false)
  })
})

describe('per-language SMS template ids (fail-closed)', () => {
  const KEYS = [
    'MSG91_OTP_TEMPLATE_ID', 'MSG91_OTP_TEMPLATE_ID_MR',
    'MSG91_OTP_TEMPLATE_ID_BN', 'MSG91_OTP_TEMPLATE_ID_TA',
    'MSG91_OTP_TEMPLATE_ID_HI', 'MSG91_TEMPLATE_ORDER_CONFIRMED',
    'MSG91_TEMPLATE_ORDER_CONFIRMED_MR', 'MSG91_ORDER_TEMPLATE_ID',
  ]
  afterEach(() => { for (const k of KEYS) delete process.env[k] })

  it('mr/bn/ta without a language-specific id fail closed, never reuse base', () => {
    process.env.MSG91_OTP_TEMPLATE_ID = 'base-id'
    for (const lang of ['mr', 'bn', 'ta'] as const) {
      expect(resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], lang)).toEqual({
        missing: `MSG91_OTP_TEMPLATE_ID_${lang.toUpperCase()}`,
      })
    }
  })

  it('language-specific id wins when set', () => {
    process.env.MSG91_OTP_TEMPLATE_ID = 'base-id'
    process.env.MSG91_OTP_TEMPLATE_ID_MR = 'mr-id'
    expect(resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], 'mr')).toEqual({
      templateId: 'mr-id', envName: 'MSG91_OTP_TEMPLATE_ID_MR',
    })
  })

  it('hi/en keep working on the base id; hi override wins over base', () => {
    process.env.MSG91_OTP_TEMPLATE_ID = 'base-id'
    expect(resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], 'hi')).toEqual({
      templateId: 'base-id', envName: 'MSG91_OTP_TEMPLATE_ID',
    })
    expect(resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], 'en')).toEqual({
      templateId: 'base-id', envName: 'MSG91_OTP_TEMPLATE_ID',
    })
    process.env.MSG91_OTP_TEMPLATE_ID_HI = 'hi-id'
    expect(resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], 'hi')).toEqual({
      templateId: 'hi-id', envName: 'MSG91_OTP_TEMPLATE_ID_HI',
    })
  })

  it('order templates: base chain for hi/en, fail-closed for mr', () => {
    process.env.MSG91_ORDER_TEMPLATE_ID = 'order-base'
    const bases = ['MSG91_TEMPLATE_ORDER_CONFIRMED', 'MSG91_ORDER_TEMPLATE_ID']
    expect(resolveSmsTemplateId(bases, 'en')).toEqual({
      templateId: 'order-base', envName: 'MSG91_ORDER_TEMPLATE_ID',
    })
    expect(resolveSmsTemplateId(bases, 'mr')).toEqual({
      missing: 'MSG91_TEMPLATE_ORDER_CONFIRMED_MR',
    })
    process.env.MSG91_TEMPLATE_ORDER_CONFIRMED_MR = 'mr-order'
    expect(resolveSmsTemplateId(bases, 'mr')).toEqual({
      templateId: 'mr-order', envName: 'MSG91_TEMPLATE_ORDER_CONFIRMED_MR',
    })
  })

  it('nothing configured reports the base env name for hi/en', () => {
    expect(resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], 'hi')).toEqual({
      missing: 'MSG91_OTP_TEMPLATE_ID',
    })
  })
})
