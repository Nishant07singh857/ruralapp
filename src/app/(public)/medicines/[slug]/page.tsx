import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { JsonLd, PublicShell, publicMetadata } from '../../_components'
import { medicineSlug, toPublicMedicine } from '@/lib/generic-substitutes'
import { CatalogueLoadError, CatalogueMedicineSection } from '../../catalogue-sections'
import { fetchMedicineBySlug, fetchSubstitutes } from '@/lib/generic-substitutes-server'

// Catalogue data changes with inventory/pricing updates and no DB is
// guaranteed at build time, so render per-request (SSR, still indexable).
// Integrator may switch to ISR (revalidate) once build-time DB access exists.
export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  let medicine: Awaited<ReturnType<typeof fetchMedicineBySlug>> = null
  try {
    medicine = await fetchMedicineBySlug(slug)
  } catch {
    medicine = null
  }
  if (!medicine) {
    return { title: 'Medicine not found | Swasth', robots: { index: false, follow: false } }
  }
  const pub = toPublicMedicine(medicine)
  const title = [pub.name, pub.strength, pub.form].filter(Boolean).join(' ')
  const metadata = publicMetadata({
    title: pub.mrpPaise ? `${title} — composition, MRP and substitute options` : `${title} — composition and substitute options`,
    description:
      `Catalogue information for ${title}${pub.manufacturer ? ` (${pub.manufacturer})` : ''}: ` +
      `composition${pub.composition ? ` ${pub.composition}` : ''}, pack size` +
      (pub.mrpPaise ? ', MRP and price comparison with other medicines of the same composition/strength/form. ' : ' and other medicines of the same composition/strength/form. Price is confirmed by the pharmacy. ') +
      'This is not medical advice; a pharmacist confirms substitutes and prescription medicine needs a valid prescription.',
    path: `/medicines/${pub.slug}`,
  })
  // Thin or restricted pages stay out of the index: no composition means
  // nothing verifiable to publish; Schedule X is never sold online.
  if (!pub.composition || pub.scheduleClass === 'X') {
    metadata.robots = { index: false, follow: true }
  }
  return metadata
}

export default async function PublicMedicinePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  let medicine: Awaited<ReturnType<typeof fetchMedicineBySlug>>
  try {
    medicine = await Promise.race([
      fetchMedicineBySlug(slug),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('catalogue timeout')), 5000),
      ),
    ])
  } catch {
    return (
      <PublicShell>
        <CatalogueLoadError retryHref={`/medicines/${slug}`} />
      </PublicShell>
    )
  }
  if (!medicine) notFound()
  const canonicalSlug = medicineSlug(medicine)
  if (slug !== canonicalSlug) permanentRedirect(`/medicines/${canonicalSlug}`)

  let result: Awaited<ReturnType<typeof fetchSubstitutes>>
  try {
    result = await Promise.race([
      fetchSubstitutes(medicine, { limit: 20, relatedLimit: 10 }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('catalogue timeout')), 5000),
      ),
    ])
  } catch {
    return (
      <PublicShell>
        <CatalogueLoadError retryHref={`/medicines/${slug}`} />
      </PublicShell>
    )
  }
  const pub = result.source
  const title = [pub.name, pub.strength, pub.form].filter(Boolean).join(' ')

  // Drug structured data mirrors visible catalogue facts only — no uses,
  // efficacy, dosage or availability claims, and no Offer (MRP is not a
  // selling price and stock is not shown on this page).
  const drugJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Drug',
    name: title,
    ...(pub.genericName ? { nonProprietaryName: pub.genericName } : {}),
    ...(pub.composition ? { activeIngredient: pub.composition } : {}),
    ...(pub.form ? { dosageForm: pub.form } : {}),
    ...(pub.manufacturer
      ? { manufacturer: { '@type': 'Organization', name: pub.manufacturer } }
      : {}),
  }
  const breadcrumbJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Find medicine', item: '/medicines' },
      { '@type': 'ListItem', position: 2, name: 'All medicines', item: '/medicines/all' },
      { '@type': 'ListItem', position: 3, name: title },
    ],
  }

  return (
    <PublicShell>
      <JsonLd data={drugJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <CatalogueMedicineSection result={result} />
    </PublicShell>
  )
}
