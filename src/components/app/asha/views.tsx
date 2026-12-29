'use client'

// ASHA panel view switch — 10 screens (plan §2 MVP):
// 1 asha-home · 2 asha-village · 3 asha-household · 4 asha-mother ·
// 5 asha-child · 6 asha-visit · 7 asha-danger · 8 asha-referral-new ·
// 9 asha-referrals · 10 asha-followup.
// Perf: pehla load sirf Aaj ka din; baaki lazy chunk (delivery pattern).

import '@/components/app/pharmacy/pharmacy.css'
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { AshaHome } from './home'
import { SkeletonList } from './ui'
import './asha.css'

function ViewSkeleton() {
  const t = useT()
  return (
    <div className="mx-auto w-full max-w-6xl pb-10" aria-label={t('common.loading')}>
      <SkeletonList rows={4} />
    </div>
  )
}

function lazyView(loader: () => Promise<React.ComponentType>) {
  return dynamic(loader, { ssr: false, loading: ViewSkeleton })
}

const AshaVillage = lazyView(() => import('./home').then((m) => m.AshaVillage))
const AshaFollowup = lazyView(() => import('./home').then((m) => m.AshaFollowup))
const AshaHousehold = lazyView(() => import('./detail').then((m) => m.AshaHousehold))
const AshaMother = lazyView(() => import('./detail').then((m) => m.AshaMother))
const AshaChild = lazyView(() => import('./detail').then((m) => m.AshaChild))
const AshaVisit = lazyView(() => import('./visit').then((m) => m.AshaVisit))
const AshaDanger = lazyView(() => import('./visit').then((m) => m.AshaDanger))
const AshaReferralNew = lazyView(() => import('./visit').then((m) => m.AshaReferralNew))
const AshaReferrals = lazyView(() => import('./referrals').then((m) => m.AshaReferrals))

export function AshaViews() {
  const view = useAppStore((s) => s.view)

  // Owner rule (2026-12-24, re-audit 2B): default English ALWAYS,
  // ASHA panel included — no forced Hindi on entry. The LangPill on
  // the home screen is the explicit choice and it persists
  // (chooseLanguage); the server preferredLanguage applies at login.

  switch (view) {
    case 'asha-village': return <AshaVillage />
    case 'asha-household': return <AshaHousehold />
    case 'asha-mother': return <AshaMother />
    case 'asha-child': return <AshaChild />
    case 'asha-visit': return <AshaVisit />
    case 'asha-danger': return <AshaDanger />
    case 'asha-referral-new': return <AshaReferralNew />
    case 'asha-referrals': return <AshaReferrals />
    case 'asha-followup': return <AshaFollowup />
    case 'asha-home':
    default: return <AshaHome />
  }
}
