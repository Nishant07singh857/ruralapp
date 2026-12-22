import type { MetadataRoute } from 'next'
import { getSiteUrl, PUBLIC_PATHS } from '@/lib/routes'

// Public pages only. Signed-in app/role/auth screens are noindex and must
// never appear here; robots.ts disallows crawling them as well.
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

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl()
  const priorities: Record<string, number> = {
    '/': 1,
    '/medicines': 0.9,
    '/pharmacies': 0.8,
    '/doctors': 0.8,
    '/labs': 0.8,
    '/help': 0.7,
  }
  return [
    ...PUBLIC_PATHS.map((path) => ({
      url: `${siteUrl}${path === '/' ? '' : path}`,
      changeFrequency: 'weekly' as const,
      priority: priorities[path] ?? 0.7,
    })),
    ...LEGAL_PATHS.map((path) => ({
      url: `${siteUrl}${path}`,
      changeFrequency: 'monthly' as const,
      priority: 0.3,
    })),
  ]
}
