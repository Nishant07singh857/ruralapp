import { JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'
import { dict as en } from '@/lib/i18n/en'
import { PharmaciesSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverLangT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Verified pharmacy network — for patients and pharmacies',
  description: "Swasth's pharmacy network is licence-verified pharmacies. Patients search the medicine catalogue and send one request; pharmacies reply with availability and price, and manage requests, inventory and orders in one place. Register your pharmacy.",
  path: '/pharmacies',
})

// English JSON-LD mirrors default-language visible copy (en dictionary).
const FAQS: FaqItem[] = Array.from({ length: 5 }, (_, i) => ({
  q: en['pub.pharm.faq' + (i + 1) + '.q'],
  a: en['pub.pharm.faq' + (i + 1) + '.a'],
}))

export default async function PublicPharmaciesPage() {
  const { t: serverT, lang: serverLang } = await serverLangT()
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <LocalizedSection name="pharmacies" serverLang={serverLang} server={<PharmaciesSectionView t={serverT} />} />
    </PublicShell>
  )
}
