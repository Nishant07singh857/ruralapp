import { JsonLd, PublicShell, faqJsonLd, publicMetadata, type FaqItem } from '../_components'
import { dict as en } from '@/lib/i18n/en'
import { HelpSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverLangT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Help — login, order, request and refund questions',
  description: 'Swasth help: answers on email-code login, medicine requests, order status, prescription upload, partner registration and refunds.',
  path: '/help',
})

// English JSON-LD mirrors default-language visible copy (en dictionary).
const FAQS: FaqItem[] = Array.from({ length: 9 }, (_, i) => ({
  q: en['pub.help.faq' + (i + 1) + '.q'],
  a: en['pub.help.faq' + (i + 1) + '.a'],
}))

export default async function PublicHelpPage() {
  const { t: serverT, lang: serverLang } = await serverLangT()
  return (
    <PublicShell>
      <JsonLd data={faqJsonLd(FAQS)} />
      <LocalizedSection name="help" serverLang={serverLang} server={<HelpSectionView t={serverT} />} />
    </PublicShell>
  )
}
