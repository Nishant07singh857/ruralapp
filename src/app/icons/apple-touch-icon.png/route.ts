import { pwaIconResponse } from '@/lib/pwa-icon'

export const runtime = 'nodejs'

// Rendered from the SVG mark — see src/lib/pwa-icon.ts (no PNG in git).
export function GET() {
  return pwaIconResponse(180, false)
}
