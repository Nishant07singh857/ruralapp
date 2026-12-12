// Server-side catalogue fetch for generic substitutes (DB access lives here,
// matching logic stays pure in generic-substitutes.ts).
//
// Candidate retrieval is deliberately broad-then-filter: composition is
// free text today, so we fetch rows whose composition/genericName mentions
// the first ingredient (bounded), then let the pure matcher prove exact
// composition+strength+form equivalence. Once the proposed normalised
// composition/molecule columns land, this becomes an indexed equality query.

import { db } from './db'
import {
  findSubstitutes,
  medicineIdFromSlug,
  normalizeComposition,
  type SubstitutableMedicine,
  type SubstitutesResult,
} from './generic-substitutes'

/** Public catalogue columns only — never stock, HSN or description. */
export const PUBLIC_MEDICINE_SELECT = {
  id: true,
  name: true,
  genericName: true,
  composition: true,
  manufacturer: true,
  strength: true,
  form: true,
  packSize: true,
  category: true,
  prescriptionRequired: true,
  schedule: true,
  mrp: true,
  imageUrl: true,
} as const

const CANDIDATE_LIMIT = 500

export async function fetchMedicineById(
  id: string,
): Promise<SubstitutableMedicine | null> {
  const medicine = await (db as any).medicine.findUnique({
    where: { id },
    select: PUBLIC_MEDICINE_SELECT,
  })
  return medicine ?? null
}

/** Resolve a public slug ("<name>-<strength>-<form>--<id>") to a medicine. */
export async function fetchMedicineBySlug(
  slug: string,
): Promise<SubstitutableMedicine | null> {
  const id = medicineIdFromSlug(slug)
  if (!id) return null
  return fetchMedicineById(id)
}

export async function fetchSubstitutes(
  source: SubstitutableMedicine,
  options: { limit?: number; relatedLimit?: number } = {},
): Promise<SubstitutesResult> {
  const composition = normalizeComposition(source.composition)
  if (!composition) {
    return findSubstitutes(source, [], options)
  }
  const firstIngredient = composition.ingredients[0]
  const candidates: SubstitutableMedicine[] = await (db as any).medicine.findMany({
    where: {
      id: { not: source.id },
      OR: [
        { composition: { contains: firstIngredient, mode: 'insensitive' } },
        { genericName: { contains: firstIngredient, mode: 'insensitive' } },
      ],
    },
    select: PUBLIC_MEDICINE_SELECT,
    take: CANDIDATE_LIMIT,
  })
  return findSubstitutes(source, candidates, options)
}

/** Bounded catalogue listing for the public medicines index (SEO hub). */
export async function fetchMedicineIndex(
  limit = 100,
): Promise<SubstitutableMedicine[]> {
  return (db as any).medicine.findMany({
    where: { composition: { not: null } },
    select: PUBLIC_MEDICINE_SELECT,
    orderBy: { name: 'asc' },
    take: Math.min(Math.max(limit, 1), 200),
  })
}
