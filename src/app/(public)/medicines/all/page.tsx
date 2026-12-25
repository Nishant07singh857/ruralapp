import { PublicShell, publicMetadata } from '../../_components'
import { toPublicMedicine } from '@/lib/generic-substitutes'
import { fetchMedicineIndex, fetchMedicineSearch } from '@/lib/generic-substitutes-server'
import { CatalogueIndexSection } from '../../catalogue-sections'

// SEO hub for per-medicine catalogue pages. SSR per request (no build-time
// DB guarantee); medicine slugs are in sitemap.ts (fetchMedicineSitemapEntries).
export const dynamic = 'force-dynamic'

export const metadata = publicMetadata({
  title: 'All medicines — composition, MRP and substitute information',
  description:
    'List of medicines in the Swasth catalogue: composition, strength, form, manufacturer, MRP and same-composition substitute options. This is not medical advice; prescription medicine only with a valid prescription and pharmacist confirmation.',
  path: '/medicines/all',
})

export default async function PublicMedicinesIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>
}) {
  const rawQ = (await searchParams).q
  const q = (Array.isArray(rawQ) ? rawQ[0] : rawQ)?.trim().slice(0, 80) ?? ''
  // ?q= searches the WHOLE catalogue server-side; the plain index
  // shows the first 200. (Client-only filtering of 100 rows made
  // everything past row 100 unfindable.)
  // Bounded + caught (re-audit 2026-12-24): a DB failure used to crash
  // this page into the generic error boundary. Now it renders the
  // catalogue shell with an honest error + retry.
  let medicines: ReturnType<typeof toPublicMedicine>[] = []
  let loadFailed = false
  try {
    const rows = await Promise.race([
      q ? fetchMedicineSearch(q, 200) : fetchMedicineIndex(200),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('catalogue timeout')), 3000),
      ),
    ])
    medicines = rows.map(toPublicMedicine).filter((med) => med.scheduleClass !== 'X')
  } catch {
    loadFailed = true
  }
  return (
    <PublicShell>
      <CatalogueIndexSection medicines={medicines} initialQuery={q} loadFailed={loadFailed} />
    </PublicShell>
  )
}
