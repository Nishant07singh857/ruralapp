// Generic substitutes — pure matching logic, no DB import (unit-testable).
//
// SAFETY CONTRACT (non-negotiable, see notes in 180d partition C):
// - A "substitute" here means ONLY: same normalised composition (same set of
//   active ingredients) + same strength + same dosage form. Anything else
//   is NOT equivalent and is returned separately, clearly labelled.
// - Schedule X is excluded entirely (never sold online, never substituted).
// - Schedule H / H1 (or Rx-required) substitutes are flagged as requiring
//   pharmacist confirmation AND a valid, verified prescription. This module
//   never authorises dispensing and never auto-substitutes: a pharmacist
//   must confirm every substitution (see the confirm API route), and the
//   order flow must still pass the schedule gate (schedule-gate.ts).
// - Missing composition / strength / form fails closed: no equivalence is
//   claimed when the catalogue data cannot prove it.
// - No medical claims: this module compares catalogue fields only. It says
//   nothing about uses, efficacy, safety or suitability for any patient.

import { classifySchedule, type ScheduleClass } from './schedule-gate'

export const SUBSTITUTES_DISCLAIMER_EN =
  'This information is from the medicine catalogue only and is not medical advice. ' +
  'A substitute with the same composition, strength and form still needs confirmation ' +
  'from a pharmacist, and prescription medicines need a valid prescription from a ' +
  'registered medical practitioner. Do not change, stop or replace any medicine ' +
  'without asking your doctor or pharmacist.'

export const SUBSTITUTES_DISCLAIMER_HI =
  'यह जानकारी केवल दवा कैटलॉग से है और यह चिकित्सा सलाह नहीं है। ' +
  'एक ही composition, strength और form वाली substitute दवा की पुष्टि भी pharmacist से ज़रूरी है, ' +
  'और prescription वाली दवाओं के लिए पंजीकृत डॉक्टर का valid prescription चाहिए। ' +
  'अपने doctor या pharmacist से पूछे बिना कोई दवा बदलें, बंद करें या उसकी जगह दूसरी दवा न लें।'

export interface SubstitutableMedicine {
  id: string
  name: string
  genericName?: string | null
  composition?: string | null
  manufacturer?: string | null
  strength?: string | null
  form?: string | null
  packSize?: string | null
  category?: string | null
  prescriptionRequired?: boolean | null
  schedule?: string | null
  /** MRP in paise (BigInt in DB, number after JSON serialisation). */
  mrp?: bigint | number | null
  imageUrl?: string | null
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

const STRENGTH_TOKEN = /(\d+(?:\.\d+)?)\s*(mcg|µg|ug|mg|g|ml|l|iu|%|w\/v|w\/w|v\/v)\b/gi

/** Convert one strength token to a canonical unit (g->mg, l->ml, ug->mcg). */
function canonicalStrengthToken(value: number, unitRaw: string): string {
  const unit = unitRaw.toLowerCase()
  if (unit === 'g') return `${trimNumber(value * 1000)}mg`
  if (unit === 'l') return `${trimNumber(value * 1000)}ml`
  if (unit === 'µg' || unit === 'ug') return `${trimNumber(value)}mcg`
  return `${trimNumber(value)}${unit}`
}

function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000)
}

/**
 * Normalise a strength string to a comparable key, e.g. "500 mg" -> "500mg",
 * "0.5g" -> "500mg", "500mg/65mg" -> "500mg/65mg" (order preserved: pairing
 * with ingredients matters for combinations). Returns null when the string
 * contains no recognisable strength token.
 */
export function normalizeStrength(raw: string | null | undefined): string | null {
  if (!raw) return null
  const tokens: string[] = []
  for (const match of raw.matchAll(STRENGTH_TOKEN)) {
    tokens.push(canonicalStrengthToken(parseFloat(match[1]), match[2]))
  }
  return tokens.length ? tokens.join('/') : null
}

export interface NormalizedComposition {
  /** Sorted ingredient names, strength tokens stripped. */
  ingredients: string[]
  /** Comparable key: ingredients joined with '+'. */
  key: string
  /** Strength embedded in the composition text, if any (e.g. "Paracetamol 500mg"). */
  embeddedStrength: string | null
}

/**
 * Normalise free-text composition ("Paracetamol 500mg + Caffeine 65mg",
 * "paracetamol, caffeine") into a sorted ingredient set. Returns null when
 * there is no usable composition text — callers must fail closed.
 */
export function normalizeComposition(
  raw: string | null | undefined,
): NormalizedComposition | null {
  if (!raw || !raw.trim()) return null
  const embeddedStrength = normalizeStrength(raw)
  const ingredients = raw
    .toLowerCase()
    .split(/[+,;]/)
    .map((part) =>
      part
        .replace(STRENGTH_TOKEN, ' ')
        .replace(/\b(ip|bp|usp|ep|tablets?|capsules?|syrup|injection|drops?|cream|ointment)\b/g, ' ')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((part) => part.length >= 3)
  if (!ingredients.length) return null
  const unique = [...new Set(ingredients)].sort()
  return { ingredients: unique, key: unique.join('+'), embeddedStrength }
}

const FORM_SYNONYMS: Record<string, string> = {
  tablet: 'tablet',
  tablets: 'tablet',
  tab: 'tablet',
  tabs: 'tablet',
  capsule: 'capsule',
  capsules: 'capsule',
  cap: 'capsule',
  caps: 'capsule',
  syrup: 'syrup',
  suspension: 'suspension',
  solution: 'solution',
  injection: 'injection',
  inj: 'injection',
  vial: 'injection',
  drops: 'drops',
  drop: 'drops',
  cream: 'cream',
  ointment: 'ointment',
  gel: 'gel',
  lotion: 'lotion',
  powder: 'powder',
  sachet: 'sachet',
  inhaler: 'inhaler',
  spray: 'spray',
  patch: 'patch',
  suppository: 'suppository',
  soap: 'soap',
  shampoo: 'shampoo',
  // Deliberately NOT merged: syrup != suspension, cream != ointment,
  // tablet != capsule. Different forms are never equivalent here.
}

/** Normalise dosage form; unknown forms keep their cleaned text (exact match only). */
export function normalizeForm(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null
  const cleaned = raw.toLowerCase().replace(/[^a-z\s-]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return null
  return FORM_SYNONYMS[cleaned] ?? cleaned
}

/** Effective strength: explicit field wins, else strength embedded in composition. */
export function effectiveStrength(med: SubstitutableMedicine): string | null {
  return normalizeStrength(med.strength) ?? normalizeComposition(med.composition)?.embeddedStrength ?? null
}

/** Parse a pack count ("10 tablets", "strip of 15", "100ml") for unit pricing. */
export function parsePackCount(packSize: string | null | undefined): number | null {
  if (!packSize) return null
  const match = packSize.match(/(\d+)\s*(tablets?|capsules?|tabs?|caps?|sachets?|units?|pcs?|pieces?)\b/i)
  if (!match) return null
  const n = parseInt(match[1], 10)
  return n > 0 ? n : null
}

function normalizePackSize(packSize: string | null | undefined): string | null {
  if (!packSize || !packSize.trim()) return null
  return packSize.toLowerCase().replace(/\s+/g, ' ').trim()
}

function mrpPaise(med: SubstitutableMedicine): number | null {
  if (med.mrp === null || med.mrp === undefined) return null
  const n = typeof med.mrp === 'bigint' ? Number(med.mrp) : med.mrp
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null
}

// ---------------------------------------------------------------------------
// Slug (until a slug column exists — see schema proposal)
// ---------------------------------------------------------------------------

export function slugifyText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
}

/**
 * Public slug for a medicine: "<name>-<strength>-<form>--<id>".
 * The id suffix keeps slugs unique/stable without a slug column; the page
 * resolves by the suffix and redirects non-canonical slugs. Once the
 * proposed `slug` column lands, prefer it and keep this as fallback.
 */
export function medicineSlug(med: SubstitutableMedicine): string {
  const parts = [med.name, med.strength ?? '', med.form ?? '']
    .map((p) => slugifyText(p))
    .filter(Boolean)
  const base = parts.join('-') || 'medicine'
  return `${base}--${med.id}`
}

/** Extract the medicine id from an id-suffixed slug, else null. */
export function medicineIdFromSlug(slug: string): string | null {
  const idx = slug.lastIndexOf('--')
  if (idx < 0) return null
  const id = slug.slice(idx + 2).trim()
  return id.length >= 8 ? id : null
}

// ---------------------------------------------------------------------------
// Assessment / matching
// ---------------------------------------------------------------------------

export type NonEquivalenceReason =
  | 'SAME_MEDICINE'
  | 'SCHEDULE_X_EXCLUDED'
  | 'MISSING_COMPOSITION'
  | 'DIFFERENT_COMPOSITION'
  | 'MISSING_STRENGTH'
  | 'DIFFERENT_STRENGTH'
  | 'MISSING_FORM'
  | 'DIFFERENT_FORM'

export interface SubstitutionAssessment {
  equivalent: boolean
  reasons: NonEquivalenceReason[]
  /** Highest schedule class of source+candidate. */
  scheduleClass: ScheduleClass
  requiresPrescription: boolean
  /** H/H1/Rx: pharmacist must confirm before any substitution. */
  requiresPharmacistConfirmation: boolean
  /** H1: dispensing-register entry required. */
  dispensingRegisterRequired: boolean
  /** Always true: this system never substitutes without a pharmacist. */
  neverAutoSubstitute: true
}

function scheduleFlags(source: SubstitutableMedicine, candidate: SubstitutableMedicine) {
  const rank: Record<ScheduleClass, number> = { OTC: 0, H: 1, H1: 2, X: 3 }
  const a = classifySchedule(source)
  const b = classifySchedule(candidate)
  const scheduleClass = rank[a] >= rank[b] ? a : b
  const requiresPrescription =
    scheduleClass === 'H' || scheduleClass === 'H1' || scheduleClass === 'X' ||
    Boolean(source.prescriptionRequired || candidate.prescriptionRequired)
  return {
    scheduleClass,
    requiresPrescription,
    requiresPharmacistConfirmation: requiresPrescription,
    dispensingRegisterRequired: scheduleClass === 'H1',
  }
}

/**
 * Assess whether `candidate` may be presented as a substitute for `source`.
 * Equivalent only on exact composition+strength+form match, never for
 * Schedule X, and never when catalogue data is missing (fail closed).
 */
export function assessSubstitution(
  source: SubstitutableMedicine,
  candidate: SubstitutableMedicine,
): SubstitutionAssessment {
  const flags = scheduleFlags(source, candidate)
  const base = { ...flags, neverAutoSubstitute: true as const }
  if (source.id === candidate.id) {
    return { equivalent: false, reasons: ['SAME_MEDICINE'], ...base }
  }
  if (classifySchedule(source) === 'X' || classifySchedule(candidate) === 'X') {
    return { equivalent: false, reasons: ['SCHEDULE_X_EXCLUDED'], ...base }
  }
  const reasons: NonEquivalenceReason[] = []
  const sourceComp = normalizeComposition(source.composition)
  const candidateComp = normalizeComposition(candidate.composition)
  if (!sourceComp || !candidateComp) reasons.push('MISSING_COMPOSITION')
  else if (sourceComp.key !== candidateComp.key) reasons.push('DIFFERENT_COMPOSITION')

  const sourceStrength = effectiveStrength(source)
  const candidateStrength = effectiveStrength(candidate)
  if (!sourceStrength || !candidateStrength) reasons.push('MISSING_STRENGTH')
  else if (sourceStrength !== candidateStrength) reasons.push('DIFFERENT_STRENGTH')

  const sourceForm = normalizeForm(source.form)
  const candidateForm = normalizeForm(candidate.form)
  if (!sourceForm || !candidateForm) reasons.push('MISSING_FORM')
  else if (sourceForm !== candidateForm) reasons.push('DIFFERENT_FORM')

  return { equivalent: reasons.length === 0, reasons, ...base }
}

export interface PublicMedicine {
  id: string
  slug: string
  name: string
  genericName: string | null
  composition: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  packSize: string | null
  category: string | null
  prescriptionRequired: boolean
  schedule: string | null
  scheduleClass: ScheduleClass
  /** MRP in paise; null when catalogue has no price. */
  mrpPaise: number | null
  imageUrl: string | null
}

/**
 * Public-safe projection: catalogue fields only. No stock, no pharmacy
 * pricing, no HSN, no free-text description (unverified provenance — could
 * contain efficacy claims), no PII.
 */
export function toPublicMedicine(med: SubstitutableMedicine): PublicMedicine {
  return {
    id: med.id,
    slug: medicineSlug(med),
    name: med.name,
    genericName: med.genericName ?? null,
    composition: med.composition ?? null,
    manufacturer: med.manufacturer ?? null,
    strength: med.strength ?? null,
    form: med.form ?? null,
    packSize: med.packSize ?? null,
    category: med.category ?? null,
    prescriptionRequired: Boolean(med.prescriptionRequired),
    schedule: med.schedule ?? null,
    scheduleClass: classifySchedule(med),
    mrpPaise: mrpPaise(med),
    imageUrl: med.imageUrl ?? null,
  }
}

export interface SubstituteOption {
  medicine: PublicMedicine
  /** MRP difference vs source in paise (positive = cheaper). Null when not comparable. */
  savingsPaise: number | null
  /** Savings as % of source MRP, 1 decimal. Null when not comparable. */
  savingsPercent: number | null
  /** Why savings is/isn't shown. */
  priceComparison: 'COMPARABLE' | 'DIFFERENT_PACK_SIZE' | 'PRICE_UNKNOWN'
  unitPricePaise: number | null
  requiresPrescription: boolean
  requiresPharmacistConfirmation: boolean
  dispensingRegisterRequired: boolean
  neverAutoSubstitute: true
}

export interface RelatedNotEquivalent {
  medicine: PublicMedicine
  /** Always false — present so UIs cannot mistake these for substitutes. */
  equivalent: false
  reasons: NonEquivalenceReason[]
  labelEn: string
  labelHi: string
}

export interface SubstitutesResult {
  source: PublicMedicine
  /** True when the source itself is Schedule X: no substitutes are offered. */
  scheduleXBlocked: boolean
  /** True when source data is too incomplete to prove any equivalence. */
  insufficientCatalogueData: boolean
  substitutes: SubstituteOption[]
  /** Same composition but different strength/form — NOT substitutes. */
  relatedNotEquivalent: RelatedNotEquivalent[]
  disclaimerEn: string
  disclaimerHi: string
}

function priceComparison(
  source: SubstitutableMedicine,
  candidate: SubstitutableMedicine,
): Pick<SubstituteOption, 'savingsPaise' | 'savingsPercent' | 'priceComparison' | 'unitPricePaise'> {
  const sourceMrp = mrpPaise(source)
  const candidateMrp = mrpPaise(candidate)
  const packCount = parsePackCount(candidate.packSize)
  const unitPricePaise =
    candidateMrp !== null && packCount ? Math.round(candidateMrp / packCount) : null
  if (sourceMrp === null || candidateMrp === null) {
    return { savingsPaise: null, savingsPercent: null, priceComparison: 'PRICE_UNKNOWN', unitPricePaise }
  }
  // Savings are only honest for the same pack size; a 10-tablet strip vs a
  // 30-tablet strip must never be shown as "67% cheaper".
  const sourcePack = normalizePackSize(source.packSize)
  const candidatePack = normalizePackSize(candidate.packSize)
  if (!sourcePack || !candidatePack || sourcePack !== candidatePack) {
    return { savingsPaise: null, savingsPercent: null, priceComparison: 'DIFFERENT_PACK_SIZE', unitPricePaise }
  }
  const savingsPaise = sourceMrp - candidateMrp
  return {
    savingsPaise,
    savingsPercent: Math.round((savingsPaise / sourceMrp) * 1000) / 10,
    priceComparison: 'COMPARABLE',
    unitPricePaise,
  }
}

/**
 * Find substitutes for `source` among `candidates` (already fetched by the
 * caller). Equivalent options are ranked cheapest-first (unit price when
 * every option has one, else MRP; unknown price last, then name).
 */
export function findSubstitutes(
  source: SubstitutableMedicine,
  candidates: SubstitutableMedicine[],
  options: { limit?: number; relatedLimit?: number } = {},
): SubstitutesResult {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50)
  const relatedLimit = Math.min(Math.max(options.relatedLimit ?? 10, 0), 20)
  const sourceComp = normalizeComposition(source.composition)
  const insufficientCatalogueData =
    !sourceComp || !effectiveStrength(source) || !normalizeForm(source.form)
  const scheduleXBlocked = classifySchedule(source) === 'X'

  const substitutes: SubstituteOption[] = []
  const related: RelatedNotEquivalent[] = []

  if (!scheduleXBlocked) {
    for (const candidate of candidates) {
      if (candidate.id === source.id) continue
      const assessment = assessSubstitution(source, candidate)
      if (assessment.equivalent) {
        substitutes.push({
          medicine: toPublicMedicine(candidate),
          ...priceComparison(source, candidate),
          requiresPrescription: assessment.requiresPrescription,
          requiresPharmacistConfirmation: assessment.requiresPharmacistConfirmation,
          dispensingRegisterRequired: assessment.dispensingRegisterRequired,
          neverAutoSubstitute: true,
        })
      } else if (
        relatedLimit > 0 &&
        sourceComp &&
        normalizeComposition(candidate.composition)?.key === sourceComp.key &&
        !assessment.reasons.includes('SCHEDULE_X_EXCLUDED')
      ) {
        related.push({
          medicine: toPublicMedicine(candidate),
          equivalent: false,
          reasons: assessment.reasons,
          labelEn:
            'Same composition but different strength or form — NOT an equivalent substitute. Only a doctor or pharmacist can decide if this is appropriate.',
          labelHi:
            'Composition वही है लेकिन strength या form अलग है — यह बराबर की substitute दवा नहीं है। यह ठीक है या नहीं, यह केवल doctor या pharmacist तय कर सकते हैं।',
        })
      }
    }
  }

  const allHaveUnitPrice =
    substitutes.length > 0 && substitutes.every((s) => s.unitPricePaise !== null)
  substitutes.sort((a, b) => {
    const av = allHaveUnitPrice ? a.unitPricePaise : a.medicine.mrpPaise
    const bv = allHaveUnitPrice ? b.unitPricePaise : b.medicine.mrpPaise
    if (av === null && bv === null) return a.medicine.name.localeCompare(b.medicine.name)
    if (av === null) return 1
    if (bv === null) return -1
    return av - bv || a.medicine.name.localeCompare(b.medicine.name)
  })
  related.sort((a, b) => a.medicine.name.localeCompare(b.medicine.name))

  return {
    source: toPublicMedicine(source),
    scheduleXBlocked,
    insufficientCatalogueData,
    substitutes: substitutes.slice(0, limit),
    relatedNotEquivalent: related.slice(0, relatedLimit),
    disclaimerEn: SUBSTITUTES_DISCLAIMER_EN,
    disclaimerHi: SUBSTITUTES_DISCLAIMER_HI,
  }
}
