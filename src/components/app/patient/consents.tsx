'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { ErrorState, LoadingState } from '@/components/design/states'
import {
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  Calendar,
  User,
  Stethoscope,
  Store,
  FlaskConical,
  Users,
} from 'lucide-react'
import { Freshness } from '@/components/app/common/states'
import { toast } from 'sonner'
import { PrivacyRightsPanel } from './privacy-rights'
import { EmptyArt, Segmented, fmtDate, useInFlightGuard, ListSearch, SortSelect, ShowMore, tOr, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

const GRANTEE_TYPES = ['DOCTOR', 'FAMILY_MEMBER', 'PHARMACY', 'LAB'] as const
type GranteeType = typeof GRANTEE_TYPES[number]
const SCOPES = ['HEALTH_RECORDS', 'PRESCRIPTIONS', 'LAB_REPORTS', 'ALL'] as const
type Scope = typeof SCOPES[number]

interface Consent {
  id: string
  patientId: string
  granteeId: string
  granteeType: string
  scope: string
  grantedAt: string
  expiresAt: string | null
  revokedAt: string | null
  status: string
  granteeName: string
  liveStatus: string
}

interface DoctorLite { id: string; user: { name: string }; specialty: string }
interface FamilyLite { id: string; name: string; relationship: string }
interface PharmacyLite { id: string; name: string }
interface LabLite { id: string; name: string }

const GRANTEE_ICON: Record<GranteeType, React.ComponentType<{ className?: string }>> = {
  DOCTOR: Stethoscope,
  FAMILY_MEMBER: Users,
  PHARMACY: Store,
  LAB: FlaskConical,
}

export function ConsentsView() {
  const t = useT()
  const guard = useInFlightGuard()
  const [consents, setConsents] = React.useState<Consent[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [grantOpen, setGrantOpen] = React.useState(false)
  const [revokeId, setRevokeId] = React.useState<string | null>(null)

  // Form state
  const [granteeType, setGranteeType] = React.useState<GranteeType>('DOCTOR')
  const [granteeId, setGranteeId] = React.useState('')
  const [scope, setScope] = React.useState<Scope>('HEALTH_RECORDS')
  const [expiresAt, setExpiresAt] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  // Lookup lists
  const [doctors, setDoctors] = React.useState<DoctorLite[]>([])
  const [family, setFamily] = React.useState<FamilyLite[]>([])
  const [pharmacies, setPharmacies] = React.useState<PharmacyLite[]>([])
  const [labs, setLabs] = React.useState<LabLite[]>([])
  const [granteesError, setGranteesError] = React.useState(false)
  const [loadedAt, setLoadedAt] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [filter, setFilter] = React.useState<'all' | 'active' | 'inactive'>('all')
  const [sort, setSort] = React.useState('newest')
  const visible = useVisibleCount(12, `${search}|${filter}|${sort}`)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Consent[] }>('/consents')
      setConsents(data.items || [])
      setLoadedAt(new Date().toISOString())
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadGrantees = React.useCallback(async () => {
    const results = await Promise.allSettled([
      api.get<{ items: DoctorLite[] }>('/doctors'),
      api.get<{ items: FamilyLite[] }>('/family-members'),
      api.get<{ items: PharmacyLite[] }>('/pharmacies?verifiedOnly=true'),
      api.get<{ items: LabLite[] }>('/labs?verifiedOnly=true'),
    ])
    const [d, f, p, l] = results
    setGranteesError(results.some((r) => r.status === 'rejected'))
    setDoctors(d.status === 'fulfilled' ? d.value.items || [] : [])
    setFamily(f.status === 'fulfilled' ? f.value.items || [] : [])
    setPharmacies(p.status === 'fulfilled' ? p.value.items || [] : [])
    setLabs(l.status === 'fulfilled' ? l.value.items || [] : [])
  }, [])

  React.useEffect(() => { load(); loadGrantees() }, [load, loadGrantees])

  const resetForm = () => {
    setGranteeType('DOCTOR')
    setGranteeId('')
    setScope('HEALTH_RECORDS')
    setExpiresAt('')
  }

  const granteeOptions = React.useMemo(() => {
    if (granteeType === 'DOCTOR') return doctors.map((d) => ({ id: d.id, name: `${d.user?.name || t('consent.type.DOCTOR')} — ${d.specialty}` }))
    if (granteeType === 'FAMILY_MEMBER') return family.map((m) => ({ id: m.id, name: `${m.name} (${m.relationship})` }))
    if (granteeType === 'PHARMACY') return pharmacies.map((p) => ({ id: p.id, name: p.name }))
    if (granteeType === 'LAB') return labs.map((l) => ({ id: l.id, name: l.name }))
    return []
    // t is a fresh closure per render; the memo only needs the lists.
  }, [granteeType, doctors, family, pharmacies, labs])

  const submit = async () => {
    if (expiresAt && expiresAt <= new Date().toISOString().slice(0, 10)) {
      toast.error(tOr(t, 'pat2.consents.expiryFuture', 'Expiry date must be in the future'))
      return
    }
    if (!granteeId) {
      toast.error(t('pat.pickGrantee'))
      return
    }
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      await api.post('/consents', {
        granteeType,
        granteeId,
        scope,
        expiresAt: expiresAt || undefined,
      })
      toast.success(t('consent.granted'))
      setGrantOpen(false)
      resetForm()
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  const [revoking, setRevoking] = React.useState(false)
  const confirmRevoke = async () => {
    if (!revokeId) return
    if (!guard.tryStart('revoke')) return
    setRevoking(true)
    try {
      await api.del(`/consents/${revokeId}`)
      toast.success(t('consent.revoked'))
      setRevokeId(null)
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('revoke'); setRevoking(false)
    }
  }

  if (loading && consents.length === 0) return <LoadingState label={t('common.loading')} />
  if (error && consents.length === 0) {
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

  const filtered = consents
    .filter((c) => {
      const active = (c.liveStatus || c.status) === 'ACTIVE'
      if (filter === 'active' && !active) return false
      if (filter === 'inactive' && active) return false
      const q = search.trim().toLowerCase()
      return !q || `${c.granteeName || ''} ${c.granteeType || ''} ${c.scope || ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'expiry'
      ? String(a.expiresAt || '9999').localeCompare(String(b.expiresAt || '9999'))
      : String(b.grantedAt || '').localeCompare(String(a.grantedAt || '')))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <Eyebrow>{t('pat2.consents.eyebrow')}</Eyebrow>
          <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
            {t('consent.title')}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
            {t('consent.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="size-5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <ArrowButton
            onClick={() => { resetForm(); setGrantOpen(true) }}
            className="w-full justify-between sm:w-auto"
          >
            {t('consent.grant')}
          </ArrowButton>
        </div>
      </header>

      {granteesError && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-5 text-base" role="alert">
          <span className="min-w-0 flex-1">{t('pat.granteesFailed')}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={loadGrantees}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      <PrivacyRightsPanel consents={consents} reload={load} />

      {/* Educational panel — trust-calm mint */}
      <Card variant="mint" className="p-focal-mint border-0 shadow-none">
        <CardContent className="px-5 sm:px-6">
          <div className="flex items-start gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
              <ShieldCheck className="size-7" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-xl font-medium tracking-tight text-sw-forest">
                {t('consent.educationTitle')}
              </h2>
              <p className="max-w-prose text-base leading-relaxed text-sw-muted">
                {t('consent.educationBody')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>{t('common.retry')}</Button>
        </p>
      ) : null}
      {consents.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ListSearch value={search} onChange={setSearch}
              placeholder={tOr(t, 'pat2.consents.search', 'Search consents')}
              label={tOr(t, 'pat2.consents.search', 'Search consents')} />
            <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
              options={[
                { value: 'newest', label: tOr(t, 'pat2.common.sortNewest', 'Newest first') },
                { value: 'expiry', label: tOr(t, 'pat2.consents.sortExpiry', 'Expiring first') },
              ]} />
          </div>
          <Segmented
            options={[
              { value: 'all', label: t('pat2.orders.all'), badge: consents.length || undefined },
              { value: 'active', label: t('consent.active'), badge: consents.filter((c) => (c.liveStatus || c.status) === 'ACTIVE').length || undefined },
              { value: 'inactive', label: tOr(t, 'pat2.consents.inactive', 'Inactive'), badge: consents.filter((c) => (c.liveStatus || c.status) !== 'ACTIVE').length || undefined },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as typeof filter)}
          />
        </>
      ) : null}
      {consents.length === 0 ? (
        <EmptyArt kind="shield"
         
          title={t('consent.empty')}
          sub={t('consent.subtitle')}
          action={
            <ArrowButton onClick={() => { resetForm(); setGrantOpen(true) }}>
              {t('consent.grant')}
            </ArrowButton>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.slice(0, visible.count).map((c) => {
            const Icon = GRANTEE_ICON[c.granteeType as GranteeType] || User
            const statusKey = c.liveStatus || c.status
            return (
              <Card key={c.id} className="p-card p-rise">
                <CardContent className="space-y-4 px-5 sm:px-6">
                  <div className="flex items-start gap-3">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
                      <Icon className="size-6" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-lg font-semibold text-sw-forest">{c.granteeName}</p>
                      <p className="text-sm text-sw-muted">{t(`consent.type.${c.granteeType}`)}</p>
                    </div>
                    {statusKey === 'ACTIVE' ? (
                      <Badge variant="lime">
                        <ShieldCheck aria-hidden="true" />
                        {t('consent.active')}
                      </Badge>
                    ) : statusKey === 'REVOKED' ? (
                      <Badge variant="outline" className="border-destructive/50 bg-destructive/10 text-destructive">
                        <ShieldAlert aria-hidden="true" />
                        {t('consent.revokedBadge')}
                      </Badge>
                    ) : (
                      <Badge variant="secondary">{t('consent.expiredBadge')}</Badge>
                    )}
                  </div>

                  <div>
                    <Badge variant="sticker">{t(`consent.scope.${c.scope}`)}</Badge>
                  </div>

                  <div className="space-y-1.5 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                    <p className="flex items-center gap-2">
                      <Calendar className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                      {t('consent.grantedOn')} {fmtDate(c.grantedAt)}
                    </p>
                    {c.expiresAt && (
                      <p className="flex items-center gap-2">
                        <Calendar className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                        {t('consent.expiresOn')} {fmtDate(c.expiresAt)}
                      </p>
                    )}
                    {c.revokedAt && (
                      <p className="flex items-center gap-2 font-medium text-destructive">
                        <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                        {t('consent.revoked')} {fmtDate(c.revokedAt)}
                      </p>
                    )}
                  </div>

                  {c.liveStatus === 'ACTIVE' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setRevokeId(c.id)}
                    >
                      <ShieldAlert className="size-5" aria-hidden="true" />
                      {t('consent.revoke')}
                    </Button>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      {consents.length > 0 && filtered.length === 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setSearch(''); setFilter('all') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
      ) : null}
      <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />

      {/* Grant dialog */}
      <Dialog open={grantOpen} onOpenChange={(o) => { if (submitting) return; setGrantOpen(o); if (!o) resetForm() }}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-md">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-xl font-medium tracking-tight text-sw-forest pe-12">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              {t('consent.grant')}
            </DialogTitle>
            <DialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pat.consentPlain')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="consent-grantee-type">{t('consent.granteeType')}</Label>
              <Select value={granteeType} onValueChange={(v) => { setGranteeType(v as GranteeType); setGranteeId('') }}>
                <SelectTrigger id="consent-grantee-type" className="w-full rounded-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {GRANTEE_TYPES.map((gt) => (
                    <SelectItem key={gt} value={gt}>{t(`consent.type.${gt}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="consent-grantee">{t('consent.grantee')}</Label>
              {granteeOptions.length === 0 ? (
                <p className="rounded-card bg-sw-sage px-4 py-3 text-base text-sw-muted">
                  {t('pat2.consents.noneAvailable', { type: t(`consent.type.${granteeType}`).toLowerCase() })}
                </p>
              ) : (
                <Select value={granteeId} onValueChange={setGranteeId}>
                  <SelectTrigger id="consent-grantee" className="w-full rounded-full"><SelectValue placeholder={t('consent.grantee')} /></SelectTrigger>
                  <SelectContent>
                    {granteeOptions.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="consent-scope">{t('consent.scope')}</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as Scope)}>
                <SelectTrigger id="consent-scope" className="w-full rounded-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SCOPES.map((s) => (
                    <SelectItem key={s} value={s}>{t(`consent.scope.${s}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="consent-expiry">{t('consent.expiry')}</Label>
              <Input
                id="consent-expiry"
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
              <p className="ps-1 text-sm text-sw-muted">{t('consent.expiryHint')}</p>
            </div>
          </div>

          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => { setGrantOpen(false); resetForm() }}>
              {t('common.cancel')}
            </Button>
            <ArrowButton
              onClick={submit}
              disabled={submitting || !granteeId}
              className="justify-between sm:justify-center"
            >
              {submitting ? t('common.loading') : t('consent.submit')}
            </ArrowButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke confirm — destructive action unmistakable */}
      <AlertDialog open={!!revokeId} onOpenChange={(o) => !o && !revoking && setRevokeId(null)}>
        <AlertDialogContent className="rounded-card max-h-[90dvh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-medium tracking-tight text-sw-forest">
              {t('consent.confirmRevoke')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('consent.confirmRevokeDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <AlertDialogCancel className="min-h-12 rounded-full px-6 text-base">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmRevoke}
              disabled={revoking}
              className="min-h-12 rounded-full bg-destructive px-6 text-base font-semibold text-destructive-foreground hover:opacity-90"
            >
              <ShieldAlert className="size-5" aria-hidden="true" />
              {t('consent.revoke')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Footer notice */}
      <p className="text-sm text-sw-muted">
        {loadedAt && <Freshness updatedAt={loadedAt} />} — {t('pat2.consents.auditNote')}
      </p>
    </div>
  )
}
