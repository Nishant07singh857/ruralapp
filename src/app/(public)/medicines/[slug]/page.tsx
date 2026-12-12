import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { AlertTriangle, Pill, ShieldCheck } from 'lucide-react'
import { JsonLd, PublicShell, publicMetadata } from '../../_components'
import { formatINR } from '@/lib/money'
import {
  SUBSTITUTES_DISCLAIMER_HI,
  medicineSlug,
  toPublicMedicine,
} from '@/lib/generic-substitutes'
import { fetchMedicineBySlug, fetchSubstitutes } from '@/lib/generic-substitutes-server'

// Catalogue data changes with inventory/pricing updates and no DB is
// guaranteed at build time, so render per-request (SSR, still indexable).
// Integrator may switch to ISR (revalidate) once build-time DB access exists.
export const dynamic = 'force-dynamic'

function scheduleText(scheduleClass: string, prescriptionRequired: boolean): string {
  if (scheduleClass === 'X') {
    return 'Schedule X — यह दवा online नहीं बेची जाती और इसकी substitute भी online नहीं दी जाती।'
  }
  if (scheduleClass === 'H1') {
    return 'Schedule H1 — valid prescription ज़रूरी है, pharmacist की पुष्टि और dispensing register में entry के बाद ही दवा मिलती है।'
  }
  if (scheduleClass === 'H' || prescriptionRequired) {
    return 'Schedule H / prescription दवा — valid prescription और pharmacist की पुष्टि के बाद ही दवा मिलती है।'
  }
  return 'इस दवा के लिए catalogue में prescription की शर्त दर्ज नहीं है — फिर भी pharmacist से पूछकर ही लें।'
}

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
    return { title: 'दवा नहीं मिली | Swasth', robots: { index: false, follow: false } }
  }
  const pub = toPublicMedicine(medicine)
  const title = [pub.name, pub.strength, pub.form].filter(Boolean).join(' ')
  const metadata = publicMetadata({
    title: `${title} — composition, MRP और substitute विकल्प`,
    description:
      `${title}${pub.manufacturer ? ` (${pub.manufacturer})` : ''} की catalogue जानकारी: ` +
      `composition${pub.composition ? ` ${pub.composition}` : ''}, pack size, MRP और ` +
      'एक ही composition/strength/form वाली अन्य दवाओं की कीमत-तुलना। ' +
      'यह चिकित्सा सलाह नहीं है; substitute की पुष्टि pharmacist करता है और prescription वाली दवा valid prescription से ही मिलती है।',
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
  const medicine = await fetchMedicineBySlug(slug)
  if (!medicine) notFound()
  const canonicalSlug = medicineSlug(medicine)
  if (slug !== canonicalSlug) permanentRedirect(`/medicines/${canonicalSlug}`)

  const result = await fetchSubstitutes(medicine, { limit: 20, relatedLimit: 10 })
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
      { '@type': 'ListItem', position: 1, name: 'दवा खोजें', item: '/medicines' },
      { '@type': 'ListItem', position: 2, name: 'सभी दवाएँ', item: '/medicines/all' },
      { '@type': 'ListItem', position: 3, name: title },
    ],
  }

  const facts: Array<[string, string]> = [
    ...(pub.genericName ? [['Generic नाम', pub.genericName] as [string, string]] : []),
    ...(pub.composition ? [['Composition', pub.composition] as [string, string]] : []),
    ...(pub.strength ? [['Strength', pub.strength] as [string, string]] : []),
    ...(pub.form ? [['Form', pub.form] as [string, string]] : []),
    ...(pub.manufacturer ? [['Manufacturer', pub.manufacturer] as [string, string]] : []),
    ...(pub.packSize ? [['Pack size', pub.packSize] as [string, string]] : []),
    ...(pub.category ? [['Category (catalogue)', pub.category] as [string, string]] : []),
    ...(pub.mrpPaise !== null
      ? [['MRP (catalogue)', formatINR(pub.mrpPaise)] as [string, string]]
      : []),
  ]

  return (
    <PublicShell>
      <JsonLd data={drugJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <section className="mx-auto max-w-4xl px-4 py-12">
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
          <Link prefetch={false} href="/medicines" className="hover:underline">दवा खोजें</Link>
          {' / '}
          <Link prefetch={false} href="/medicines/all" className="hover:underline">सभी दवाएँ</Link>
          {' / '}
          <span aria-current="page">{pub.name}</span>
        </nav>

        <p className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <Pill className="h-3.5 w-3.5" aria-hidden /> दवा जानकारी (catalogue)
        </p>
        <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight">{title}</h1>
        {pub.genericName ? (
          <p className="mt-2 text-muted-foreground">Generic: {pub.genericName}</p>
        ) : null}

        <div className="mt-6 flex items-start gap-3 rounded-xl border border-border bg-secondary p-4 text-sm leading-relaxed text-warning dark:border-border dark:bg-secondary dark:text-warning">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p>{SUBSTITUTES_DISCLAIMER_HI}</p>
        </div>

        <dl className="mt-8 divide-y divide-border/60 rounded-xl border border-border/60">
          {facts.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[10rem_1fr] gap-3 px-5 py-3 text-sm">
              <dt className="font-medium text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div className="grid grid-cols-[10rem_1fr] gap-3 px-5 py-3 text-sm">
            <dt className="font-medium text-muted-foreground">Prescription नियम</dt>
            <dd>{scheduleText(pub.scheduleClass, pub.prescriptionRequired)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          इस page पर दवा के उपयोग (uses), खुराक (dosage) या असर की जानकारी नहीं दी गई है, क्योंकि
          catalogue में ऐसी सत्यापित जानकारी उपलब्ध नहीं है। उपयोग और खुराक के लिए अपने doctor या
          pharmacist से पूछें। MRP catalogue कीमत है — pharmacy की असली कीमत और stock app में order
          से पहले दिखता है।
        </p>

        <h2 className="mt-12 text-2xl font-bold tracking-tight">
          एक ही composition, strength और form वाली अन्य दवाएँ
        </h2>
        {result.scheduleXBlocked ? (
          <p className="mt-4 rounded-xl border border-border/60 bg-muted/30 p-5 text-sm leading-relaxed">
            Schedule X दवाओं के substitute विकल्प online नहीं दिखाए जाते। अपने doctor से सीधे
            सलाह लें।
          </p>
        ) : result.insufficientCatalogueData ? (
          <p className="mt-4 rounded-xl border border-border/60 bg-muted/30 p-5 text-sm leading-relaxed">
            इस दवा के catalogue record में composition/strength/form की पूरी जानकारी नहीं है, इसलिए
            कोई substitute विकल्प नहीं दिखाया जा रहा है। Pharmacist से पूछकर ही कोई विकल्प चुनें।
          </p>
        ) : result.substitutes.length === 0 ? (
          <p className="mt-4 rounded-xl border border-border/60 bg-muted/30 p-5 text-sm leading-relaxed">
            Catalogue में एक ही composition, strength और form वाली कोई अन्य दवा नहीं मिली।
            अलग strength या form वाली दवा अपने आप substitute नहीं होती — pharmacist से पूछें।
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              नीचे की दवाओं का composition, strength और form catalogue के अनुसार वही है। फिर भी
              कोई भी बदलाव pharmacist की पुष्टि के बिना न करें
              {pub.prescriptionRequired || pub.scheduleClass !== 'OTC'
                ? ' और valid prescription ज़रूरी है'
                : ''}
              । बचत केवल एक ही pack size पर दिखाई गई है।
            </p>
            <div className="mt-5 overflow-x-auto rounded-xl border border-border/60">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="px-4 py-3 font-semibold">दवा</th>
                    <th className="px-4 py-3 font-semibold">Manufacturer</th>
                    <th className="px-4 py-3 font-semibold">Pack</th>
                    <th className="px-4 py-3 font-semibold">MRP</th>
                    <th className="px-4 py-3 font-semibold">अंतर</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {result.substitutes.map((option) => (
                    <tr key={option.medicine.id}>
                      <td className="px-4 py-3">
                        <Link prefetch={false}
                          href={`/medicines/${option.medicine.slug}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {option.medicine.name}
                        </Link>
                        {option.requiresPharmacistConfirmation ? (
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Prescription + pharmacist पुष्टि ज़रूरी
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">{option.medicine.manufacturer ?? '—'}</td>
                      <td className="px-4 py-3">{option.medicine.packSize ?? '—'}</td>
                      <td className="px-4 py-3">
                        {option.medicine.mrpPaise !== null
                          ? formatINR(option.medicine.mrpPaise)
                          : 'कीमत उपलब्ध नहीं'}
                      </td>
                      <td className="px-4 py-3">
                        {option.priceComparison === 'COMPARABLE' &&
                        option.savingsPaise !== null &&
                        option.savingsPercent !== null
                          ? option.savingsPaise > 0
                            ? `${formatINR(option.savingsPaise)} कम (${option.savingsPercent}%)`
                            : option.savingsPaise < 0
                              ? `${formatINR(-option.savingsPaise)} ज़्यादा`
                              : 'वही MRP'
                          : option.priceComparison === 'DIFFERENT_PACK_SIZE'
                            ? 'Pack size अलग — तुलना नहीं'
                            : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {result.relatedNotEquivalent.length > 0 ? (
          <>
            <h2 className="mt-12 text-xl font-bold tracking-tight">
              अलग strength/form वाली दवाएँ — substitute नहीं हैं
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              इनका composition वही है लेकिन strength या form अलग है, इसलिए ये बराबर की substitute
              नहीं हैं। ये आपके लिए ठीक हैं या नहीं, यह केवल doctor या pharmacist तय कर सकते हैं।
            </p>
            <ul className="mt-4 divide-y divide-border/60 rounded-xl border border-border/60">
              {result.relatedNotEquivalent.map((related) => (
                <li key={related.medicine.id} className="px-5 py-3 text-sm">
                  <Link prefetch={false}
                    href={`/medicines/${related.medicine.slug}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {[related.medicine.name, related.medicine.strength, related.medicine.form]
                      .filter(Boolean)
                      .join(' ')}
                  </Link>
                  <span className="ml-2 text-xs font-medium text-warning dark:text-[#D9A441]">
                    बराबर substitute नहीं
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <div className="mt-12 flex items-start gap-3 rounded-xl border border-border/60 bg-muted/30 p-5 text-sm leading-relaxed">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          <div>
            <p>{SUBSTITUTES_DISCLAIMER_HI}</p>
            <p className="mt-3">
              दवा चाहिए तो{' '}
              <Link prefetch={false} href="/app/medicines" className="font-medium text-primary hover:underline">
                app में खोजें
              </Link>{' '}
              या{' '}
              <Link prefetch={false} href="/pharmacies" className="font-medium text-primary hover:underline">
                verified pharmacies
              </Link>{' '}
              देखें। आपातकाल में 112 पर कॉल करें।
            </p>
          </div>
        </div>
      </section>
    </PublicShell>
  )
}
