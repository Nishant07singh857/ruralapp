'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Users, RefreshCw, Search, Phone, Mail, Calendar, Stethoscope, Store, HeartPulse,
  ShieldCheck, AlertCircle,
} from 'lucide-react'
import { ErrorState } from '@/components/app/common/states'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { AdminHero, HeroStat, RowList, SkeletonRows, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { useAppStore } from '@/store/app-store'
import { RichRow } from '@/components/design/rich-row'
import { EmptyArt } from '@/components/design/empty-art'
import { toast } from 'sonner'
import { AdminCreateIdButton } from '@/components/app/admin/create-id'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtDate, fmtNumber } from '@/components/app/common/format-date'

interface PatientRel { id: string; city?: string | null; state?: string | null; pincode?: string | null }
interface DoctorRel { id: string; specialty: string; verificationStatus: string; rating: number }
interface PharmacyRel { id: string; name: string; verificationStatus: string; city?: string | null }

interface UserRow {
  id: string
  name: string
  email: string
  phone?: string | null
  role: string
  active: boolean
  mustChangePassword?: boolean
  createdAt: string
  patient?: PatientRel | null
  doctor?: DoctorRel | null
  pharmacy?: PharmacyRel | null
}

function initials(name?: string | null) {
  return String(name || '?').trim().split(/\s+/).map((p) => p[0] || '').slice(0, 2).join('').toUpperCase() || '?'
}

const ROLE_TONE: Record<string, string> = {
  PATIENT: 'bg-sw-mint text-sw-forest border-sw-hairline',
  FAMILY_MEMBER: 'bg-sw-mint text-sw-forest border-sw-hairline',
  DOCTOR: 'bg-sw-mint text-sw-forest border-sw-hairline',
  PHARMACY_ADMIN: 'bg-sw-mint text-sw-forest border-sw-hairline',
  PHARMACIST: 'bg-sw-mint text-sw-forest border-sw-hairline',
  ADMIN: 'bg-sw-forest text-sw-lime border-sw-forest',
  SUPER_ADMIN: 'bg-sw-forest text-sw-lime border-sw-forest',
  DELIVERY_PARTNER: 'bg-sw-sage text-sw-forest border-sw-hairline',
  SUPPORT_AGENT: 'bg-sw-sage text-sw-forest border-sw-hairline',
}

function RoleBadge({ role, t }: { role: string; t: (k: string) => string }) {
  const cls = ROLE_TONE[role] || 'bg-sw-sage text-sw-forest border-sw-hairline'
  return (
    <Badge variant="outline" className={`${cls} font-medium`}>
      {t(`role.${role}`) || role}
    </Badge>
  )
}

function verificationBadge(status: string, t: (k: string) => string) {
  if (status === 'APPROVED') {
    return <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline"><ShieldCheck className="h-3 w-3 me-1" />{t('settle.admin.approved')}</Badge>
  }
  if (status === 'REJECTED') {
    return <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40"><AlertCircle className="h-3 w-3 me-1" />{t('order.status.REJECTED')}</Badge>
  }
  return <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline"><Calendar className="h-3 w-3 me-1" />{t('order.payment.PENDING')}</Badge>
}

export function AdminUsers() {
  const t = useT()

  const viewParams = useAppStore((s) => s.viewParams)
  const [users, setUsers] = React.useState<UserRow[]>([])
  const [total, setTotal] = React.useState(0)
  const [visible, setVisible] = React.useState(50)
  const loadRef = React.useRef(false)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState(viewParams.q || '')
  const [role, setRole] = React.useState<string>('all')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<UserRow | null>(null)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: UserRow[]; total: number }>('/admin/users')
      const items = safeArr<UserRow>(data?.items).filter((u) => u && u.id)
        .map((u) => ({ ...u, name: u.name || '—', email: u.email || '', role: u.role || 'PATIENT' }))
      setUsers(items)
      setTotal(safeNum(data?.total, items.length))
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = users.filter((u) => {
    if (role !== 'all' && u.role !== role) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q)
        || (u.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || q) || u.id.toLowerCase() === q
    }
    return true
  })

  const roleCounts = React.useMemo(() => {
    const m: Record<string, number> = {}
    for (const u of users) m[u.role] = (m[u.role] || 0) + 1
    return m
  }, [users])

  const openDetail = (u: UserRow) => {
    setSelected(u)
    setDetailOpen(true)
  }

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      <AdminHero
        eyebrow={t('admin4.users.eyebrow')}
        title={t('admin.users')}
        sub={t('admin4.users.allPlatformUsersWithTheirRole')}
        value={fmtNumber(users.length)}
        valueLabel={t('admin4.users.queueLabel')}
        action={(
          <div className="flex flex-wrap items-center justify-end gap-2">
            <AdminCreateIdButton onCreated={load} />
            <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
              <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>
          </div>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('doc.patients')} value={roleCounts.PATIENT || 0} />
          <HeroStat label={t('adm.verify.g.doctor')} value={roleCounts.DOCTOR || 0} />
          <HeroStat label={t('admin.pharmacies')} value={roleCounts.PHARMACY_ADMIN || 0} />
          <HeroStat label={t('coupon.active')} value={users.filter((u) => u.active).length} sub={t('admin6.users.ofTotal', { n: users.length })} />
        </div>
      </AdminHero>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.users.searchByNameOrEmail')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setVisible(50) }}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.users.searchUsers')}
          />
        </div>
        <Select value={role} onValueChange={(v) => { setRole(v); setVisible(50) }}>
          <SelectTrigger id="admin-users-role-filter" className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.users.filterByRole')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('admin4.audit.allRoles')}</SelectItem>
            <SelectItem value="PATIENT">{t('admin4.users.rolePatients', { n: roleCounts.PATIENT || 0 })}</SelectItem>
            <SelectItem value="DOCTOR">{t('admin4.users.roleDoctors', { n: roleCounts.DOCTOR || 0 })}</SelectItem>
            <SelectItem value="PHARMACY_ADMIN">{t('admin4.users.rolePharmacyAdmins', { n: roleCounts.PHARMACY_ADMIN || 0 })}</SelectItem>
            <SelectItem value="ADMIN">{t('admin4.users.roleAdmins', { n: roleCounts.ADMIN || 0 })}</SelectItem>
            {['SUPER_ADMIN','LAB_ADMIN','LAB_OPERATOR','DELIVERY_PARTNER','ASHA_WORKER','SUPPORT_AGENT','PHARMACIST','FAMILY_MEMBER'].map((r) => (
              <SelectItem key={r} value={r}>{t(`role.${r}`)} ({roleCounts[r] || 0})</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>


      {error && users.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {total > users.length ? (
        <p className="text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">{users.length} / {total}</p>
      ) : null}
      {loading && users.length === 0 ? (
        <SkeletonRows label={t('common.loading')} rows={6} />
      ) : error && users.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          action={search || role !== 'all' ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setRole('all'); setVisible(50) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined}
          kind={search || role !== 'all' ? 'search' : 'heart'}
          title={search || role !== 'all' ? t('admin4.users.noMatchingUsers') : t('admin4.users.noUsersYet')}
          sub={search || role !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.users.usersWillAppearHereOnceThey')}
        />
      ) : (
        <>
        <RowList label={t('admin.users')}>
          {filtered.slice(0, visible).map((u) => (
            <RichRow
              key={u.id}
              avatarText={u.name}
              avatarTone={u.role === 'ADMIN' || u.role === 'SUPER_ADMIN' ? 'forest' : u.role === 'DOCTOR' ? 'olive' : 'mint'}
              title={(
                <span className="inline-flex flex-wrap items-center gap-2">
                  {u.name}
                  {u.mustChangePassword && (
                    <span className="rounded-full bg-sw-lime px-2 py-0.5 text-sm font-bold text-sw-forest-deep">{t('adm.createId.pendingBadge')}</span>
                  )}
                </span>
              )}
              sub={[u.email ? u.email.replace(/^(.).*(@.*)$/, '$1•••$2') : null, u.phone ? `•••${u.phone.slice(-4)}` : null].filter(Boolean).join(' · ')}
              status={t(`role.${u.role}`) || u.role}
              statusTone={u.active ? 'ok' : 'muted'}
              meta={`${u.active ? t('coupon.active') : t('coupon.inactive')} · ${fmtDate(u.createdAt)}`}
              onClick={() => openDetail(u)}
            />
          ))}
        </RowList>
        <LoadMore shown={Math.min(visible, filtered.length)} total={filtered.length}
          label={t('common.viewAll')} onMore={() => setVisible((v) => v + 50)} />
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-lg">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-bold tracking-tight text-sw-forest">
              <Avatar className="size-12 shrink-0 bg-sw-forest text-sw-lime"><AvatarFallback className="bg-sw-forest font-bold text-sw-lime">{selected ? initials(selected.name) : '?'}</AvatarFallback></Avatar>
              <div className="min-w-0">
                <div className="break-words">{selected?.name || '—'}</div>
                <DialogDescription className="text-sm">{selected?.email}</DialogDescription>
              </div>
            </DialogTitle>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 text-base">
                <div>
                  <div className="text-sm text-sw-muted">{t('adm.createId.role')}</div>
                  <div className="mt-1"><RoleBadge role={selected.role} t={t} /></div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('support.status')}</div>
                  <div className="mt-1">
                    {selected.active ? (
                      <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline">{t('coupon.active')}</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-sw-sage text-sw-forest border-sw-hairline">{t('coupon.inactive')}</Badge>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('pro3.pharm.phone')}</div>
                  <div className="text-base tabular-nums">{selected.phone ? formatPhoneIN(selected.phone) : '—'}</div>
                </div>
                <div>
                  <div className="text-sm text-sw-muted">{t('admin4.users.joined')}</div>
                  <div className="text-base">{fmtDateTime(selected.createdAt)}</div>
                </div>
              </div>

              {selected.patient && (
                <div className="rounded-card bg-sw-mint p-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.6)]">
                  <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                    <HeartPulse className="h-3.5 w-3.5" />{t('admin4.users.patientProfile')}</div>
                  <div className="text-sm text-sw-muted">
                    {[selected.patient.city, selected.patient.state, selected.patient.pincode].filter(Boolean).join(', ') || t('admin4.users.noAddressOnFile')}
                  </div>
                </div>
              )}

              {selected.doctor && (
                <div className="rounded-card bg-sw-mint p-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.6)]">
                  <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                    <Stethoscope className="h-3.5 w-3.5" />{t('admin4.users.doctorProfile')}</div>
                  <div className="text-sm space-y-1">
                    <div><span className="text-sw-muted">{t('admin4.users.specialty')}</span> {selected.doctor.specialty || '—'}</div>
                    <div><span className="text-sw-muted">{t('admin4.users.verification')}</span> {verificationBadge(selected.doctor.verificationStatus, t)}</div>
                    <div><span className="text-sw-muted">{t('admin4.users.rating')}</span> {Number.isFinite(selected.doctor.rating) && selected.doctor.rating > 0 ? selected.doctor.rating.toFixed(1) : '—'}</div>
                  </div>
                </div>
              )}

              {selected.pharmacy && (
                <div className="rounded-card bg-sw-mint p-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.6)]">
                  <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                    <Store className="h-3.5 w-3.5" />{t('admin4.users.pharmacyProfile')}</div>
                  <div className="text-sm space-y-1">
                    <div><span className="text-sw-muted">{t('admin4.createId.name')}</span> {selected.pharmacy.name}</div>
                    <div><span className="text-sw-muted">{t('admin4.users.verification')}</span> {verificationBadge(selected.pharmacy.verificationStatus, t)}</div>
                    {selected.pharmacy.city && <div><span className="text-sw-muted">{t('admin4.users.city')}</span> {selected.pharmacy.city}</div>}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
