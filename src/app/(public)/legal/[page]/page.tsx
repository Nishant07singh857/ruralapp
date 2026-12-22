import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import type { LegalPage } from '@/store/app-store'
import { publicMetadata } from '../../_components'
import { LegalRouteClient } from './legal-route-client'

const LEGAL_TITLES: Record<LegalPage, string> = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
  refund: 'Refund Policy',
  shipping: 'Shipping & Delivery Policy',
  disclaimer: 'Medical Disclaimer',
  accessibility: 'Accessibility Statement',
  cookie: 'Cookie Policy',
  'acceptable-use': 'Acceptable Use Policy',
  security: 'Security Policy',
  'responsible-disclosure': 'Responsible Disclosure',
}

// Sirf upar wale 10 slug asal page hain. dynamicParams=false bina
// bad slug streaming shell ke saath soft-404 (200) deta tha — ab
// Next use sachha 404 deta hai (re-audit 2026-12-21).
export const dynamicParams = false

export function generateStaticParams() {
  return Object.keys(LEGAL_TITLES).map((page) => ({ page }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ page: string }>
}): Promise<Metadata> {
  const { page } = await params
  const title = LEGAL_TITLES[page as LegalPage]
  if (!title) return {}
  return publicMetadata({
    title,
    description: `Swasth ${title} — rural healthcare, medicine discovery and verified pharmacy network.`,
    path: `/legal/${page}`,
  })
}

export default async function LegalPageRoute({
  params,
}: {
  params: Promise<{ page: string }>
}) {
  const { page } = await params
  const title = LEGAL_TITLES[page as LegalPage]
  if (!title) notFound()
  return <LegalRouteClient page={page as LegalPage} title={title} />
}
