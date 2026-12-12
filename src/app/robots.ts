import type { MetadataRoute } from 'next'
import { getSiteUrl } from '@/lib/routes'

// Public pages are crawlable; everything signed-in or API is not.
// (This replaces the old public/robots.txt, which allowed crawling
// everything including /app and /api.)
export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl()
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/medicines', '/pharmacies', '/doctors', '/help', '/legal/'],
        disallow: [
          '/app',
          '/pharmacy/$',
          '/pharmacy/',
          '/doctor/$',
          '/doctor/',
          '/delivery',
          '/lab',
          '/admin',
          '/api/',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/pharmacy-register',
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  }
}
