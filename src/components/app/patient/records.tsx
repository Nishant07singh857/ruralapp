'use client'

import dynamic from 'next/dynamic'

const AbhaPanel = dynamic(() => import('./abha').then(m => m.AbhaPanel), { ssr: false })
const InsurancePanel = dynamic(() => import('./insurance').then(m => m.InsurancePanel), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { ErrorState, LoadingState } from '@/components/design/states'
import { Sticker } from '@/components/design/sticker'
import {
  ShieldCheck,
  FileText,
  Pill,
  Users,
  Calendar,
  AlertTriangle,
  Lock,
} from 'lucide-react'
import {
  StatusBadge,
  Currency,
  Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { EmptyArt, ListSearch, ShowMore, fmtDate, safeNumber, statusLabel, tOr, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface RxItem {
  id?: string
  medicineName: string
  strength?: string | null
  dosage?: string | null
  frequency?: string | null
  duration?: string | null
  quantity?: number | null
  instructions?: string | null
}

interface Prescription {
  id: string
  status: string
  doctorName: string | null
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
}

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
}

interface Order {
  id: string
  orderCode: string
  status: string
  fulfilmentType: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
  pharmacy: { name: string }
}

interface FamilyMember {
  id: string
  name: string
  relationship: string
  dob: string | null
  gender: string | null
}

const DELIVERED = ['DELIVERED']
function initials(name: string | null | undefined) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  return parts.map((n) => n[0]).slice(0, 2).join('').toUpperCase() || '?'
}
const RELATIONSHIPS = ['Self', 'Father', 'Mother', 'Spouse', 'Child', 'Other']
const GENDERS = ['male', 'female', 'other']

const tabTriggerClass =
  'min-h-12 min-w-0 flex-1 gap-2 px-2 text-base sm:px-5 data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream dark:data-[state=active]:bg-sw-forest dark:data-[state=active]:text-sw-cream'

function CountPill({ count }: { count: number }) {
  return (
    <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-sw-lime px-2 py-0.5 text-sm font-semibold text-sw-forest tabular-nums">
      {count}
    </span>
  )
}

export function RecordsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [tab, setTab] = React.useState<'prescriptions' | 'medications' | 'family'>('prescriptions')

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [orders, setOrders] = React.useState<Order[]>([])
  const [members, setMembers] = React.useState<FamilyMember[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [partialError, setPartialError] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const visible = useVisibleCount(12, `${tab}|${search}`)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const results = await Promise.allSettled([
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ items: Order[] }>('/orders'),
        api.get<{ items: FamilyMember[] }>('/family-members'),
      ])
      const [p, o, f] = results
      if (results.every((r) => r.status === 'rejected')) {
        throw (results[0] as PromiseRejectedResult).reason
      }
      setPartialError(results.some((r) => r.status === 'rejected'))
      // Keep previous data for a failed list instead of blanking it.
      if (p.status === 'fulfilled') setPrescriptions(Array.isArray(p.value.items) ? p.value.items : [])
      if (o.status === 'fulfilled') setOrders(Array.isArray(o.value.items) ? o.value.items : [])
      if (f.status === 'fulfilled') setMembers(Array.isArray(f.value.items) ? f.value.items : [])
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const deliveredOrders = orders.filter((o) => DELIVERED.includes(o.status))
  const medicationHistory = deliveredOrders.flatMap((o) =>
    (o.items || []).map((it) => ({
      ...it,
      orderCode: o.orderCode,
      pharmacyName: o.pharmacy?.name || '',
      createdAt: o.createdAt,
    }))
  )

  const q = search.trim().toLowerCase()
  const filteredRx = prescriptions.filter((rx) => !q || `${rx.doctorName || ''} ${rx.status || ''} ${(rx.items || []).map((i) => i.medicineName || '').join(' ')}`.toLowerCase().includes(q))
  const filteredMeds = medicationHistory.filter((m) => !q || `${m.medicineName || ''} ${m.orderCode || ''} ${m.pharmacyName || ''}`.toLowerCase().includes(q))
  const filteredMembers = members.filter((m) => !q || `${m.name || ''} ${m.relationship || ''}`.toLowerCase().includes(q))
  const activeTotal = tab === 'prescriptions' ? filteredRx.length : tab === 'medications' ? filteredMeds.length : filteredMembers.length
  const activeAll = tab === 'prescriptions' ? prescriptions.length : tab === 'medications' ? medicationHistory.length : members.length

  if (loading && prescriptions.length === 0 && orders.length === 0 && members.length === 0) return <LoadingState label={t('common.loading')} />
  if (error && prescriptions.length === 0 && orders.length === 0 && members.length === 0) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink">
      <header className="space-y-3">
        <Eyebrow>{t('pat2.records.eyebrow')}</Eyebrow>
        <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
          {t('nav.records')}
        </h1>
        <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
          {t('pat2.records.sub')}
        </p>
      </header>

      {partialError && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-5 text-base" role="alert">
          <span className="min-w-0 flex-1">{t('pat.recordsPartial')}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {/* Consent / control panel — trust-calm mint, one primary action */}
      <Card variant="mint" className="p-focal-mint border-0 shadow-none">
        <CardContent className="px-5 sm:px-6">
          <div className="flex flex-wrap items-start gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
              <ShieldCheck className="size-7" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 basis-64 space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-medium tracking-tight text-sw-forest">
                  {t('pat.recordsSub')}
                </h2>
                <Sticker tone="white">
                  <ShieldCheck aria-hidden="true" />
                  {t('pat.patientControlled')}
                </Sticker>
              </div>
              <p className="max-w-prose text-base leading-relaxed text-sw-muted">
                {t('pat2.records.consentBody')}
              </p>
              <div className="pt-2">
                <ArrowButton onClick={() => setView('consents')}>
                  <span className="inline-flex items-center gap-2">
                    <Lock className="size-5" aria-hidden="true" />
                    {t('consent.manage')}
                  </span>
                </ArrowButton>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="space-y-4">
        <TabsList className="min-h-14 w-full border-sw-hairline bg-sw-sage sm:w-fit">
          <TabsTrigger value="prescriptions" className={tabTriggerClass}>
            <FileText className="size-5" aria-hidden="true" />
            {t('rx.title')}
            <CountPill count={prescriptions.length} />
          </TabsTrigger>
          <TabsTrigger value="medications" className={tabTriggerClass}>
            <Pill className="size-5" aria-hidden="true" />
            {t('pat2.records.medication')}
            <CountPill count={medicationHistory.length} />
          </TabsTrigger>
          <TabsTrigger value="family" className={tabTriggerClass}>
            <Users className="size-5" aria-hidden="true" />
            {t('nav.family')}
            <CountPill count={members.length} />
          </TabsTrigger>
        </TabsList>
        {activeAll > 0 ? (
          <ListSearch value={search} onChange={setSearch}
            placeholder={tOr(t, 'pat2.records.search', 'Search records')}
            label={tOr(t, 'pat2.records.search', 'Search records')} />
        ) : null}
        {activeAll > 0 && activeTotal === 0 ? (
          <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
            action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
        ) : null}

        {/* Prescriptions tab — document rows on a hairline ledger */}
        <TabsContent value="prescriptions">
          {prescriptions.length === 0 ? (
            <EmptyArt kind="doc"
             
              title={t('rx.empty')}
              action={
                <ArrowButton onClick={() => setView('prescriptions')}>
                  {t('rx.upload')}
                </ArrowButton>
              }
            />
          ) : (
            <Card className="p-card py-0">
              <CardContent className="px-5 sm:px-6">
                <ul className="divide-y divide-sw-hairline">
                  {filteredRx.slice(0, visible.count).map((p) => (
                    <li key={p.id} className="flex flex-wrap items-start gap-4 py-5">
                      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
                        <FileText className="size-6" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1 basis-56 space-y-1">
                        <p className="break-words text-lg font-semibold text-sw-forest">
                          {p.doctorName || t('pat.unknownDoctor')}
                        </p>
                        <p className="line-clamp-2 text-base leading-relaxed text-sw-muted">
                          {(p.items || []).map((i) => i.medicineName).join(', ') || t('pat2.records.documentOnly')}
                        </p>
                        {p.issuedAt && (
                          <p className="flex items-center gap-2 pt-1 text-sm text-sw-muted">
                            <Calendar className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                            {fmtDate(p.issuedAt)}
                          </p>
                        )}
                      </div>
                      <StatusBadge status={p.status} label={statusLabel(t, 'rx.status', p.status)} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Medications tab — timeline */}
        <TabsContent value="medications">
          {medicationHistory.length === 0 ? (
            <EmptyArt kind="doc"
             
              title={t('pat.noMedHistory')}
              sub={t('pat2.records.medEmptyMsg')}
              action={
                <ArrowButton onClick={() => setView('find-medicine')}>
                  {t('home.findMedicine')}
                </ArrowButton>
              }
            />
          ) : (
            <Card className="p-card p-rise">
              <CardContent className="px-5 sm:px-6">
                <ol className="relative ms-2 space-y-1">
                  {filteredMeds.slice(0, visible.count).map((m) => (
                    <li key={`${m.orderCode}-${m.id}`} className="flex gap-4">
                      <div className="flex flex-col items-center" aria-hidden="true">
                        <span className="mt-1.5 size-3.5 shrink-0 rounded-full bg-sw-lime ring-2 ring-sw-olive" />
                        <span className="w-px flex-1 bg-sw-hairline" />
                      </div>
                      <div className="min-w-0 flex-1 pb-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <p className="text-lg font-semibold text-sw-forest">{m.medicineName}</p>
                            <p className="text-base text-sw-muted">
                              {t('pat2.records.qty', { qty: m.quantity })} ·{' '}
                              <Currency amount={safeNumber(m.price) * safeNumber(m.quantity)} />
                            </p>
                            <p className="text-sm text-sw-muted">
                              {t('pat2.records.from', { pharmacy: m.pharmacyName })}
                            </p>
                          </div>
                          <div className="space-y-1.5 text-end">
                            <Sticker tone="sage">{m.orderCode}</Sticker>
                            <p className="text-sm text-sw-muted">
                              <Freshness updatedAt={m.createdAt} />
                            </p>
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Family tab */}
        <TabsContent value="family">
          {members.length === 0 ? (
            <EmptyArt kind="doc"
             
              title={t('pat.noFamilyAdded')}
              sub={t('pat.noFamilyAddedMsg')}
              action={
                <ArrowButton onClick={() => setView('family')}>
                  {t('nav.family')}
                </ArrowButton>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredMembers.slice(0, visible.count).map((m) => (
                <Card key={m.id} className="p-card p-rise">
                  <CardContent className="space-y-4 px-5 sm:px-6">
                    <div className="flex items-center gap-4">
                      <Avatar className="size-14 shrink-0">
                        <AvatarFallback className="bg-sw-lime text-lg font-semibold text-sw-forest">
                          {initials(m.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="break-words text-lg font-semibold text-sw-forest">{m.name}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">
                            {RELATIONSHIPS.includes(m.relationship)
                              ? t(`pat.rel.${m.relationship.toLowerCase()}`)
                              : m.relationship}
                          </Badge>
                          {m.gender && (
                            <span className="text-sm text-sw-muted">
                              {GENDERS.includes(m.gender) ? t(`pat.${m.gender}`) : m.gender}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {m.dob && (
                      <p className="flex items-center gap-2 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                        <Calendar className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                        {fmtDate(m.dob)}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
        <ShowMore shown={Math.min(visible.count, activeTotal)} total={activeTotal}
          onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
          countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, activeTotal)} of ${activeTotal}`, { shown: Math.min(visible.count, activeTotal), total: activeTotal })} />
      </Tabs>

      <div className="flex items-start gap-3 rounded-card bg-sw-sage px-5 py-4 text-base leading-relaxed text-sw-muted">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden="true" />
        <span>{t('pat2.records.footer')}</span>
      </div>
      <AbhaPanel />
      <InsurancePanel />
    </div>
  )
}
