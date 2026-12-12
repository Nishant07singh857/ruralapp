import Link from 'next/link'
import { AlertTriangle, Pill } from 'lucide-react'
import { PublicShell, publicMetadata } from '../../_components'
import { SUBSTITUTES_DISCLAIMER_HI, toPublicMedicine } from '@/lib/generic-substitutes'
import { fetchMedicineIndex } from '@/lib/generic-substitutes-server'

// SEO hub for per-medicine catalogue pages. SSR per request (no build-time
// DB guarantee); integrator adds this path + medicine slugs to sitemap.ts.
export const dynamic = 'force-dynamic'

export const metadata = publicMetadata({
  title: 'सभी दवाएँ — composition, MRP और substitute जानकारी',
  description:
    'Swasth catalogue की दवाओं की सूची: composition, strength, form, manufacturer, MRP और एक ही composition वाली substitute विकल्पों की जानकारी। यह चिकित्सा सलाह नहीं है; prescription वाली दवा valid prescription और pharmacist पुष्टि से ही मिलती है।',
  path: '/medicines/all',
})

export default async function PublicMedicinesIndexPage() {
  const medicines = (await fetchMedicineIndex(100))
    .map(toPublicMedicine)
    .filter((med) => med.scheduleClass !== 'X')

  return (
    <PublicShell>
      <section className="mx-auto max-w-4xl px-4 py-12">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          <Pill className="h-3.5 w-3.5" aria-hidden /> दवा catalogue
        </p>
        <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight">सभी दवाएँ</h1>
        <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">
          हर दवा के page पर composition, strength, form, manufacturer और MRP के साथ एक ही
          composition/strength/form वाली अन्य दवाओं की कीमत-तुलना मिलेगी। दवा खोजकर stock देखना हो
          तो{' '}
          <Link prefetch={false} href="/medicines" className="font-medium text-primary hover:underline">
            दवा खोज
          </Link>{' '}
          page देखें।
        </p>

        <div className="mt-6 flex items-start gap-3 rounded-xl border border-border bg-secondary p-4 text-sm leading-relaxed text-warning dark:border-border dark:bg-secondary dark:text-warning">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p>{SUBSTITUTES_DISCLAIMER_HI}</p>
        </div>

        {medicines.length === 0 ? (
          <p className="mt-8 rounded-xl border border-border/60 bg-muted/30 p-5 text-sm">
            अभी catalogue में कोई दवा सूचीबद्ध नहीं है।
          </p>
        ) : (
          <ul className="mt-8 divide-y divide-border/60 rounded-xl border border-border/60">
            {medicines.map((med) => (
              <li key={med.id} className="px-5 py-3 text-sm">
                <Link prefetch={false}
                  href={`/medicines/${med.slug}`}
                  className="font-medium text-primary hover:underline"
                >
                  {[med.name, med.strength, med.form].filter(Boolean).join(' ')}
                </Link>
                {med.composition ? (
                  <span className="block text-muted-foreground">{med.composition}</span>
                ) : null}
                {med.prescriptionRequired || med.scheduleClass !== 'OTC' ? (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Prescription ज़रूरी
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </PublicShell>
  )
}
