import { JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'
import { dict as en } from '@/lib/i18n/en'
import { MedicinesSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverLangT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Find medicine — catalogue search and pharmacy request',
  description: 'Search the medicine catalogue on Swasth by brand, generic or salt to confirm your medicine, then send one request — pharmacies in the network reply with availability and price. The catalogue does not show live stock. Prescription medicine only after pharmacist verification.',
  path: '/medicines',
})

// English JSON-LD mirrors default-language visible copy (en dictionary).
const FAQS: FaqItem[] = Array.from({ length: 5 }, (_, i) => ({
  q: en['pub.med.faq' + (i + 1) + '.q'],
  a: en['pub.med.faq' + (i + 1) + '.a'],
}))

export default async function PublicMedicinesPage() {
  const { t: serverT, lang: serverLang } = await serverLangT()
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <LocalizedSection name="medicines" serverLang={serverLang} server={<MedicinesSectionView t={serverT} />} />
    </PublicShell>
  )
}
