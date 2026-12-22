import { PublicShell, publicMetadata } from '../_components'
import { LabsSection } from '../page-sections'

export const metadata = publicMetadata({
  title: 'Lab tests — verified labs near you',
  description:
    'Find verified labs on Swasth, see their tests, and book a lab test with home sample collection where the lab offers it — for patients in villages and small towns.',
  path: '/labs',
})

export default function PublicLabsPage() {
  return (
    <PublicShell>
      <LabsSection />
    </PublicShell>
  )
}
