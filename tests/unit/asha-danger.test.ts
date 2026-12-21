// ASHA danger rules (plan §3) — pure evaluateDanger.
// App nidaan nahi karta; ye sirf bhejo/nazar/ghar-dekhbhal sanket hai.
import { describe, expect, it } from 'vitest'
import {
  evaluateDanger,
  MOTHER_DANGER_SIGNS,
  POSTPARTUM_DANGER_SIGNS,
  NEWBORN_DANGER_SIGNS,
  ADULT_DANGER_SIGNS,
  HIGH_RISK_FACTORS,
} from '@/lib/asha'

describe('BP seema (140/90)', () => {
  it('139/89 GREEN (seema se neeche)', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], systolic: 139, diastolic: 89 }).result).toBe('GREEN')
  })
  it('140/90 RED', () => {
    const r = evaluateDanger({ kind: 'MOTHER', signs: [], systolic: 140, diastolic: 90 })
    expect(r.result).toBe('RED')
    expect(r.reasons).toContain('bp_high')
  })
  it('sirf systolic 140 RED, sirf diastolic 90 RED', () => {
    expect(evaluateDanger({ kind: 'MOTHER', systolic: 140, diastolic: 70 }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'MOTHER', systolic: 120, diastolic: 90 }).result).toBe('RED')
  })
  it('demo kahani: BP 150/100 + sir dard RED, dono reason', () => {
    const r = evaluateDanger({ kind: 'MOTHER', signs: ['severe_headache'], systolic: 150, diastolic: 100 })
    expect(r.result).toBe('RED')
    expect(r.reasons).toEqual(expect.arrayContaining(['sign:severe_headache', 'bp_high']))
  })
  it('BP naap hi nahi to BP rule nahi lagta', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: [] }).result).toBe('GREEN')
  })
})

describe('har kind ke danger sign RED', () => {
  it.each(MOTHER_DANGER_SIGNS)('maa sign %s RED', (sign) => {
    const r = evaluateDanger({ kind: 'MOTHER', signs: [sign] })
    expect(r.result).toBe('RED')
    expect(r.reasons).toContain(`sign:${sign}`)
  })
  it.each(POSTPARTUM_DANGER_SIGNS)('delivery-baad sign %s RED (MOTHER kind)', (sign) => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: [sign] }).result).toBe('RED')
  })
  it.each(NEWBORN_DANGER_SIGNS)('navjaat sign %s RED', (sign) => {
    const r = evaluateDanger({ kind: 'CHILD', signs: [sign] })
    expect(r.result).toBe('RED')
    expect(r.reasons).toContain(`sign:${sign}`)
  })
  it.each(ADULT_DANGER_SIGNS)('adult sign %s RED', (sign) => {
    expect(evaluateDanger({ kind: 'ADULT', signs: [sign] }).result).toBe('RED')
  })
})

describe('navjaat wazan', () => {
  it('1.79 kg RED', () => {
    const r = evaluateDanger({ kind: 'CHILD', signs: [], weightKg: 1.79 })
    expect(r.result).toBe('RED')
    expect(r.reasons).toContain('newborn_weight_below_1_8')
  })
  it('1.8 kg GREEN (seema par RED nahi)', () => {
    expect(evaluateDanger({ kind: 'CHILD', signs: [], weightKg: 1.8 }).result).toBe('GREEN')
  })
  it('maa ka kam wazan is rule se RED nahi', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], weightKg: 45 }).result).toBe('GREEN')
  })
})

describe('high-risk YELLOW, saaf GREEN', () => {
  it.each(HIGH_RISK_FACTORS)('high-risk %s akela YELLOW', (factor) => {
    const r = evaluateDanger({ kind: 'MOTHER', signs: [], highRisk: [factor] })
    expect(r.result).toBe('YELLOW')
    expect(r.reasons).toContain(`high_risk:${factor}`)
  })
  it('high-risk + danger sign = RED (RED jeet-ta hai)', () => {
    expect(
      evaluateDanger({ kind: 'MOTHER', signs: ['vaginal_bleeding'], highRisk: ['twins'] }).result,
    ).toBe('RED')
  })
  it('kuch nahi = GREEN, reasons khaali', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: [], systolic: 110, diastolic: 70 })).toEqual({
      result: 'GREEN',
      reasons: [],
    })
    expect(evaluateDanger({ kind: 'CHILD', signs: [], weightKg: 2.6 }).result).toBe('GREEN')
  })
  it('anjaan sign key chup-chaap GREEN nahi — YELLOW', () => {
    const r = evaluateDanger({ kind: 'MOTHER', signs: ['kuch_galat_key'] })
    expect(r.result).toBe('YELLOW')
    expect(r.reasons).toContain('unknown_sign:kuch_galat_key')
  })
})

describe('sign key lists stable hain', () => {
  it('saari keys snake_case aur duplicate-free (apni list ke andar)', () => {
    for (const list of [MOTHER_DANGER_SIGNS, POSTPARTUM_DANGER_SIGNS, NEWBORN_DANGER_SIGNS, ADULT_DANGER_SIGNS, HIGH_RISK_FACTORS]) {
      expect(new Set(list).size).toBe(list.length)
      for (const key of list) expect(key).toMatch(/^[a-z0-9_]+$/)
    }
  })
})

describe('frontend alias keys canonical par jaati hain', () => {
  it('fits/bleeding/not_feeding RED (anjaan bankar YELLOW nahi)', () => {
    expect(evaluateDanger({ kind: 'MOTHER', signs: ['fits'] }).reasons).toContain('sign:convulsions')
    expect(evaluateDanger({ kind: 'MOTHER', signs: ['bleeding'] }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'CHILD', signs: ['not_feeding'] }).result).toBe('RED')
    expect(evaluateDanger({ kind: 'CHILD', signs: ['cord_red_pus'] }).result).toBe('RED')
  })
})
