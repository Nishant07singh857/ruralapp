import { PublicShell, publicMetadata } from '../../_components'
import { toPublicMedicine } from '@/lib/generic-substitutes'
import { fetchMedicineIndex } from '@/lib/generic-substitutes-server'
import { CatalogueIndexSection } from '../../catalogue-sections'

// SEO hub for per-medicine catalogue pages. SSR per request (no build-time
// DB guarantee); integrator adds this path + medicine slugs to sitemap.ts.
export const dynamic = 'force-dynamic'

export const metadata = publicMetadata({
  title: 'All medicines — composition, MRP and substitute information',
  description:
    'List of medicines in the Swasth catalogue: composition, strength, form, manufacturer, MRP and same-composition substitute options. This is not medical advice; prescription medicine only with a valid prescription and pharmacist confirmation.',
  path: '/medicines/all',
})

export default async function PublicMedicinesIndexPage() {
  const medicines = (await fetchMedicineIndex(100))
    .map(toPublicMedicine)
    .filter((med) => med.scheduleClass !== 'X')
  return (
    <PublicShell>
      <CatalogueIndexSection medicines={medicines} />
    </PublicShell>
  )
}
