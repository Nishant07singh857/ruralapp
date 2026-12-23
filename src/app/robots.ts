import type { MetadataRoute } from 'next'
import { getSiteUrl } from '@/lib/routes'

// Public pages are crawlable; everything signed-in or API is not.
// (This replaces the old public/robots.txt, which allowed crawling
// everything including /app and /api.)
//
// Audit D-12: robots matching is prefix-based, so a bare `/lab`
// disallow also blocked the public `/labs` landing page, and `/labs`
// was missing from the sitemap census (PUBLIC_PATHS). Panel disallows
// below use the exact `/panel$` + `/panel/` forms so they can never
// swallow a longer public path (/labs, /doctors, /pharmacies), and
// every public page is explicitly allowed as a second line of defence.
export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl()
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/medicines',
          '/pharmacies',
          '/doctors',
          '/labs',
          '/help',
          '/accessibility',
          '/legal/',
        ],
        disallow: [
          '/app$',
          '/app/',
          '/pharmacy$',
          '/pharmacy/',
          '/doctor$',
          '/doctor/',
          '/delivery$',
          '/delivery/',
          '/lab$',
          '/lab/',
          '/asha$',
          '/asha/',
          '/admin$',
          '/admin/',
          '/api/',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/pharmacy-register',
          '/partner-apply',
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  }
}
