import { PublicShell, publicMetadata } from '../_components'
import { AccessibilitySection } from '../page-sections'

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
      <AccessibilitySection />
    </PublicShell>
  )
}
