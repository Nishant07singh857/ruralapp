import { JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from './_components'
import { getSiteUrl } from '@/lib/routes'
import { HomeSectionsView } from './home-sections-view'
import { LocalizedSection } from './localized-section'
import { serverT } from './server-t'
import { dict as hi } from '@/lib/i18n/hi'

export const metadata = publicMetadata({
  title: 'Find medicine — search the catalogue, send a request',
  description: 'Search the medicine catalogue on Swasth, send one request, and pharmacies in the network reply with availability and price. Prescription medicine only after pharmacist verification. Doctor appointments and lab tests too — for villages and small towns.',
  path: '/',
})

// English SEO JSON-LD mirrors default-language visible copy.
const FAQS: FaqItem[] = [
  { q: 'My medicine is not available at a nearby pharmacy. How will Swasth help?', a: 'Search the medicine catalogue in the app to confirm the name, then send one request. It goes to pharmacies in the network, and whoever has the medicine replies with availability and price — you compare and choose. The catalogue does not show live stock.' },
  { q: 'Can I get prescription medicine without a prescription?', a: 'No. Medicines that need a prescription are never given without a valid prescription and pharmacist verification. Upload your prescription in the app; the pharmacist checks it before proceeding.' },
  { q: 'Will medicine come home, or do I collect it from the pharmacy?', a: 'It depends on the pharmacy and your area. Where delivery is available, the order comes home; otherwise pickup is offered. Options are shown clearly while ordering.' },
  { q: 'What do I need to use Swasth?', a: 'Just say what you need. Login only when required — a code comes to your email, no password to remember. There is no mobile-number login. With an account you can search medicine, send requests, and book doctor appointments and lab tests.' },
  { q: 'How does my pharmacy join Swasth?', a: 'Fill in your pharmacy and licence details on the pharmacy register page. After verification, your pharmacy can see patient medicine requests, manage inventory, and take orders.' },
]

export default function PublicHomePage() {
  const siteUrl = getSiteUrl()
  return (
    <PublicShell>
      <JsonLd data={{ '@context': 'https://schema.org', '@graph': [
        { '@type': 'Organization', name: 'Swasth', url: siteUrl, logo: `${siteUrl}/logo.svg`, description: 'Rural healthcare platform: medicine catalogue search, pharmacy requests with availability and price replies, doctor appointments and lab tests for rural India.' },
        { '@type': 'WebSite', name: 'Swasth', url: siteUrl, inLanguage: 'en-IN' },
      ] }} />
      <JsonLd data={faqJsonLd(FAQS, 'en-IN')} />
      <JsonLd data={faqJsonLd(
        [1, 2, 3, 4, 5].map((n) => ({
          q: (hi as Record<string, string>)[`pub.faq${n}.q`] || '',
          a: (hi as Record<string, string>)[`pub.faq${n}.a`] || '',
        })).filter((f) => f.q && f.a),
        'hi-IN',
      )} />
      <LocalizedSection name="home" server={<HomeSectionsView t={serverT} />} />
    </PublicShell>
  )
}
