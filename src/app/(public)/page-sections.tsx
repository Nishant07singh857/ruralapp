'use client'
// Client variants of the public sub-page sections, lazy-loaded by
// localized-section.tsx only for non-English chosen languages.
// English visitors get the server-rendered views (page-sections-view)
// with no section JS in first load (Lighthouse LCP).
import { useT } from '@/components/app/common/use-t'
import {
  AccessibilitySectionView, DoctorsSectionView, HelpSectionView,
  LabsSectionView, MedicinesSectionView, PharmaciesSectionView,
} from './page-sections-view'

export function MedicinesSectionClient() {
  const t = useT()
  return <MedicinesSectionView t={t} />
}
export function PharmaciesSectionClient() {
  const t = useT()
  return <PharmaciesSectionView t={t} />
}
export function DoctorsSectionClient() {
  const t = useT()
  return <DoctorsSectionView t={t} />
}
export function LabsSectionClient() {
  const t = useT()
  return <LabsSectionView t={t} />
}
export function HelpSectionClient() {
  const t = useT()
  return <HelpSectionView t={t} />
}
export function AccessibilitySectionClient() {
  const t = useT()
  return <AccessibilitySectionView t={t} />
}
