// Server-side catalogue fetch for generic substitutes (DB access lives here,
// matching logic stays pure in generic-substitutes.ts).
//
// Candidate retrieval is deliberately broad-then-filter: composition is
// free text today, so we fetch rows whose composition/genericName mentions
// the first ingredient (bounded), then let the pure matcher prove exact
// composition+strength+form equivalence. Once the proposed normalised
// composition/molecule columns land, this becomes an indexed equality query.

// Fully typed Prisma queries (audit P2 any-ratchet): PUBLIC_MEDICINE_SELECT
// is a const select, so findUnique/findMany return exactly the
// SubstitutableMedicine shape — no untyped casts needed.
import { db } from './db'
import {
  findSubstitutes,
  medicineIdFromSlug,
  medicineSlug,
  normalizeComposition,
  toPublicMedicine,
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
  const medicine = await db.medicine.findUnique({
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
  const candidates: SubstitutableMedicine[] = await db.medicine.findMany({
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
  return db.medicine.findMany({
    where: { composition: { not: null } },
    select: PUBLIC_MEDICINE_SELECT,
    orderBy: { name: 'asc' },
    take: Math.min(Math.max(limit, 1), 200),
  })
}

/**
 * Server-side catalogue search for /medicines/all?q=… — the page used
 * to fetch only the first 100 index rows and filter in the browser,
 * so a medicine beyond row 100 "did not exist" in search. This
 * searches the whole catalogue (name/generic/composition/
 * manufacturer/strength, case-insensitive contains), bounded.
 */
export async function fetchMedicineSearch(
  query: string,
  limit = 200,
): Promise<SubstitutableMedicine[]> {
  const q = query.trim().slice(0, 80)
  if (!q) return fetchMedicineIndex(limit)
  const contains = { contains: q, mode: 'insensitive' as const }
  return db.medicine.findMany({
    where: {
      composition: { not: null },
      OR: [
        { name: contains },
        { genericName: contains },
        { composition: contains },
        { manufacturer: contains },
        { strength: contains },
      ],
    },
    select: PUBLIC_MEDICINE_SELECT,
    orderBy: { name: 'asc' },
    take: Math.min(Math.max(limit, 1), 200),
  })
}

/**
 * Sitemap census for per-medicine catalogue pages (audit D-13).
 * Only indexable pages: composition present (thin pages are noindex)
 * and not Schedule X (never sold online, also noindex) — mirroring
 * generateMetadata in medicines/[slug]/page.tsx so the sitemap never
 * advertises a page that tells crawlers to stay away. Bounded well
 * under the 50k sitemap URL limit; split via generateSitemaps if the
 * catalogue ever outgrows it. lastModified is the row's createdAt
 * (Medicine has no updatedAt — claiming a fresher date would be fake).
 */
export async function fetchMedicineSitemapEntries(
  limit = 10000,
): Promise<{ slug: string; lastModified: Date }[]> {
  const rows: (SubstitutableMedicine & { createdAt: Date })[] = await db.medicine.findMany({
    where: { composition: { not: null } },
    select: { ...PUBLIC_MEDICINE_SELECT, createdAt: true },
    orderBy: { name: 'asc' },
    take: Math.min(Math.max(limit, 1), 10000),
  })
  return rows
    .filter((row) => toPublicMedicine(row).scheduleClass !== 'X')
    .map((row) => ({ slug: medicineSlug(row), lastModified: row.createdAt }))
}
