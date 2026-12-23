import { PublicShell, publicMetadata } from '../_components'
import { LabsSectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Lab tests — book a test, home collection where offered',
  description:
    'Find verified labs on Swasth, see their tests, and book a lab test with home sample collection where the lab offers it — for patients in villages and small towns.',
  path: '/labs',
})

export default function PublicLabsPage() {
  return (
    <PublicShell>
      <LocalizedSection name="labs" server={<LabsSectionView t={serverT} />} />
    </PublicShell>
  )
}
