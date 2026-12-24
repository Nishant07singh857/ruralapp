import { PublicShell, publicMetadata } from '../_components'
import { LabsSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverLangT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Lab tests — book a test, home collection where offered',
  description:
    'Find verified labs on Swasth, see their tests, and book a lab test with home sample collection where the lab offers it — for patients in villages and small towns.',
  path: '/labs',
})

export default async function PublicLabsPage() {
  const { t: serverT, lang: serverLang } = await serverLangT()
  return (
    <PublicShell>
      <LocalizedSection name="labs" serverLang={serverLang} server={<LabsSectionView t={serverT} />} />
    </PublicShell>
  )
}
