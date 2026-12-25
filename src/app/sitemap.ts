import type { MetadataRoute } from 'next'
import { getSiteUrl, PUBLIC_PATHS } from '@/lib/routes'

// Public pages only. Signed-in app/role/auth screens are noindex and must
// never appear here; robots.ts disallows crawling them as well.
//
// Medicine catalogue pages are included from the DB (audit D-13): only
// indexable rows (composition present, not Schedule X — same rule as
// the page's own robots metadata). No DB at build/request time must
// never take the whole sitemap down, so a fetch failure degrades to
// the static census and the next regeneration retries. Regenerated
// hourly rather than cached forever, so new catalogue rows appear
// without a redeploy.
export const revalidate = 3600

const LEGAL_PATHS = [
  '/legal/privacy',
  '/legal/terms',
  '/legal/refund',
  '/legal/shipping',
  '/legal/disclaimer',
  '/legal/accessibility',
  '/legal/cookie',
  '/legal/acceptable-use',
  '/legal/security',
  '/legal/responsible-disclosure',
]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl()
  const priorities: Record<string, number> = {
    '/': 1,
    '/medicines': 0.9,
    '/pharmacies': 0.8,
    '/doctors': 0.8,
    '/labs': 0.8,
    '/help': 0.7,
  }
  let medicineEntries: MetadataRoute.Sitemap = []
  try {
    // No DATABASE_URL (build/test without DB): skip the catalogue
    // entirely instead of instantiating Prisma just to fail.
    if (!process.env.DATABASE_URL) throw new Error('no DATABASE_URL')
    const { fetchMedicineSitemapEntries } = await import(
      '@/lib/generic-substitutes-server'
    )
    const medicines = await fetchMedicineSitemapEntries()
    medicineEntries = medicines.map((med) => ({
      url: `${siteUrl}/medicines/${med.slug}`,
      lastModified: med.lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    }))
  } catch {
    // DB unavailable (e.g. build without DATABASE_URL): static census
    // only; medicine URLs return on the next successful regeneration.
    medicineEntries = []
  }
  return [
    ...PUBLIC_PATHS.map((path) => ({
      url: `${siteUrl}${path === '/' ? '' : path}`,
      changeFrequency: 'weekly' as const,
      priority: priorities[path] ?? 0.7,
    })),
    ...medicineEntries,
    ...LEGAL_PATHS.map((path) => ({
      url: `${siteUrl}${path}`,
      changeFrequency: 'monthly' as const,
      priority: 0.3,
    })),
  ]
}
