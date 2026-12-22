import { PublicShell, publicMetadata } from '../_components'
import { AccessibilitySectionView } from '../page-sections-view'
import { LocalizedSection } from '../localized-section'
import { serverT } from '../server-t'

export const metadata = publicMetadata({
  title: 'Accessibility Statement',
  description:
    'Swasth accessibility statement: we target WCAG 2.2 Level AA, what we have implemented, known limitations, and how to report an accessibility problem.',
  path: '/accessibility',
})

// Honest statement: target AA, implemented measures listed only where
// they exist in code, NO certification claim — external audit pending.
export default function AccessibilityPage() {
  return (
    <PublicShell>
      <LocalizedSection name="accessibility" server={<AccessibilitySectionView t={serverT} />} />
    </PublicShell>
  )
}
