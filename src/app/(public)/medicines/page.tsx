import { JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'
import { dict as en } from '@/lib/i18n/en'
import { MedicinesSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Find medicine — stock, price and pharmacy request',
  description: 'Search medicine on Swasth by brand, generic or salt, see stock at verified pharmacies near you, and send a request for availability and price if out of stock. Prescription medicine only after pharmacist verification.',
  path: '/medicines',
})

// English JSON-LD mirrors default-language visible copy (en dictionary).
const FAQS: FaqItem[] = Array.from({ length: 5 }, (_, i) => ({
  q: en['pub.med.faq' + (i + 1) + '.q'],
  a: en['pub.med.faq' + (i + 1) + '.a'],
}))

export default function PublicMedicinesPage() {
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <LocalizedSection name="medicines" server={<MedicinesSectionView t={serverT} />} />
    </PublicShell>
  )
}
