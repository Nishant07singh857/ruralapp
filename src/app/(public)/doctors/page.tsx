import { JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'
import { dict as en } from '@/lib/i18n/en'
import { DoctorsSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverLangT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Doctor appointments and lab tests',
  description: 'Find a doctor and book an appointment on Swasth, keep digital prescriptions in your health records, and book tests at nearby labs — for patients in villages and small towns.',
  path: '/doctors',
})

// English JSON-LD mirrors default-language visible copy (en dictionary).
const FAQS: FaqItem[] = Array.from({ length: 5 }, (_, i) => ({
  q: en['pub.doc.faq' + (i + 1) + '.q'],
  a: en['pub.doc.faq' + (i + 1) + '.a'],
}))

export default async function PublicDoctorsPage() {
  const { t: serverT, lang: serverLang } = await serverLangT()
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <LocalizedSection name="doctors" serverLang={serverLang} server={<DoctorsSectionView t={serverT} />} />
    </PublicShell>
  )
}
