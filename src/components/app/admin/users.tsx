'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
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
import {
  LoadingState, EmptyState, ErrorState,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { AdminCreateIdButton } from '@/components/app/admin/create-id'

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

function initials(name: string) {
  return name.split(' ').map((p) => p[0] || '').slice(0, 2).join('').toUpperCase()
}

const ROLE_TONE: Record<string, string> = {
  PATIENT: 'bg-sw-mint text-sw-forest border-sw-hairline',
  FAMILY_MEMBER: 'bg-sw-mint text-sw-forest border-sw-hairline',
  DOCTOR: 'bg-sw-mint text-sw-forest border-sw-hairline',
  PHARMACY_ADMIN: 'bg-sw-mint text-sw-forest border-sw-hairline',
  PHARMACIST: 'bg-sw-mint text-sw-forest border-sw-hairline',
  ADMIN: 'bg-destructive/10 text-destructive border-destructive/40',
  SUPER_ADMIN: 'bg-destructive/10 text-destructive border-destructive/40',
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

  const [users, setUsers] = React.useState<UserRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [role, setRole] = React.useState<string>('all')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<UserRow | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: UserRow[]; total: number }>('/admin/users')
      setUsers(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = users.filter((u) => {
    if (role !== 'all' && u.role !== role) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return u.name.toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q)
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
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.users.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('admin.users')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.users.allPlatformUsersWithTheirRole')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-6xl font-medium tabular-nums tracking-tight text-sw-forest">{users.length}</span><span className="text-lg text-sw-muted">{t('admin4.users.queueLabel')}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminCreateIdButton onCreated={load} />
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} className="min-h-12 rounded-full">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.users.searchByNameOrEmail')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.users.searchUsers')}
          />
        </div>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.users.filterByRole')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('admin4.audit.allRoles')}</SelectItem>
            <SelectItem value="PATIENT">{t('admin4.users.rolePatients', { n: roleCounts.PATIENT || 0 })}</SelectItem>
            <SelectItem value="DOCTOR">{t('admin4.users.roleDoctors', { n: roleCounts.DOCTOR || 0 })}</SelectItem>
            <SelectItem value="PHARMACY_ADMIN">{t('admin4.users.rolePharmacyAdmins', { n: roleCounts.PHARMACY_ADMIN || 0 })}</SelectItem>
            <SelectItem value="ADMIN">{t('admin4.users.roleAdmins', { n: roleCounts.ADMIN || 0 })}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Summary tiles */}
      {!loading && !error && users.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-sage"><div className="text-[13px] text-sw-muted">{t('admin4.users.totalUsers')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{users.length}</div></CardContent></Card>
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest"><div className="text-[13px] font-medium">{t('doc.patients')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{roleCounts.PATIENT || 0}</div></CardContent></Card>
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest"><div className="text-[13px] font-medium">{t('adm.verify.g.doctor')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{roleCounts.DOCTOR || 0}</div></CardContent></Card>
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest"><div className="text-[13px] font-medium">{t('admin.pharmacies')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{roleCounts.PHARMACY_ADMIN || 0}</div></CardContent></Card>
        </div>
      )}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search || role !== 'all' ? t('admin4.users.noMatchingUsers') : t('admin4.users.noUsersYet')}
          message={search || role !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.users.usersWillAppearHereOnceThey')}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((u) => (
              <Card
                key={u.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(u)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(u)}
                className="pressable cursor-pointer transition-colors hover:border-sw-olive/60 hover:bg-sw-sage/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                <CardContent className="space-y-2">
                  <div className="flex items-start gap-3">
                    <Avatar className="size-12 shrink-0 bg-sw-forest text-sw-lime"><AvatarFallback className="bg-sw-forest font-semibold text-sw-lime">{initials(u.name) || '?'}</AvatarFallback></Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="break-words text-lg font-semibold text-sw-forest">{u.name}</div>
                      <div className="flex items-center gap-1.5 break-all text-base text-sw-muted"><Mail className="size-4 shrink-0" aria-hidden="true" />{u.email}</div>
                      {u.phone && <div className="flex items-center gap-1.5 text-base tabular-nums text-sw-muted"><Phone className="size-4 shrink-0" aria-hidden="true" />{u.phone}</div>}
                    </div>
                    <RoleBadge role={u.role} t={t} />
                  </div>
                  <div className="flex items-center justify-between text-[13px] text-sw-muted pt-1.5 border-t border-sw-hairline">
                    <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{new Date(u.createdAt).toLocaleDateString()}</span>
                    <span className="inline-flex flex-wrap gap-1">
                      {u.active ? (
                        <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline text-[13px]">{t('coupon.active')}</Badge>
                      ) : (
                        <Badge variant="outline" className="bg-sw-sage text-sw-forest border-sw-hairline text-[13px]">{t('coupon.inactive')}</Badge>
                      )}
                      {u.mustChangePassword && (
                        <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline text-[13px]">{t('adm.createId.pendingBadge')}</Badge>
                      )}
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-[1.75rem] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-medium tracking-tight text-sw-forest">
              <Avatar className="size-12 shrink-0 bg-sw-forest text-sw-lime"><AvatarFallback className="bg-sw-forest font-semibold text-sw-lime">{selected ? initials(selected.name) : '?'}</AvatarFallback></Avatar>
              <div className="min-w-0">
                <div className="break-words">{selected?.name}</div>
                <DialogDescription className="text-[13px]">{selected?.email}</DialogDescription>
              </div>
            </DialogTitle>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 text-base">
                <div>
                  <div className="text-[13px] text-sw-muted">{t('adm.createId.role')}</div>
                  <div className="mt-1"><RoleBadge role={selected.role} t={t} /></div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('support.status')}</div>
                  <div className="mt-1">
                    {selected.active ? (
                      <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline">{t('coupon.active')}</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-sw-sage text-sw-forest border-sw-hairline">{t('coupon.inactive')}</Badge>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('pro3.pharm.phone')}</div>
                  <div className="text-base">{selected.phone || '—'}</div>
                </div>
                <div>
                  <div className="text-[13px] text-sw-muted">{t('admin4.users.joined')}</div>
                  <div className="text-base">{new Date(selected.createdAt).toLocaleString()}</div>
                </div>
              </div>

              {selected.patient && (
                <div className="rounded-[1.25rem] bg-sw-mint p-4">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-sw-forest">
                    <HeartPulse className="h-3.5 w-3.5" />{t('admin4.users.patientProfile')}</div>
                  <div className="text-[13px] text-sw-muted">
                    {[selected.patient.city, selected.patient.state, selected.patient.pincode].filter(Boolean).join(', ') || t('admin4.users.noAddressOnFile')}
                  </div>
                </div>
              )}

              {selected.doctor && (
                <div className="rounded-[1.25rem] bg-sw-mint p-4">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-sw-forest">
                    <Stethoscope className="h-3.5 w-3.5" />{t('admin4.users.doctorProfile')}</div>
                  <div className="text-[13px] space-y-1">
                    <div><span className="text-sw-muted">{t('admin4.users.specialty')}</span> {selected.doctor.specialty}</div>
                    <div><span className="text-sw-muted">{t('admin4.users.verification')}</span> {verificationBadge(selected.doctor.verificationStatus, t)}</div>
                    <div><span className="text-sw-muted">{t('admin4.users.rating')}</span> {selected.doctor.rating?.toFixed(1) || '—'}</div>
                  </div>
                </div>
              )}

              {selected.pharmacy && (
                <div className="rounded-[1.25rem] bg-sw-mint p-4">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-sw-forest">
                    <Store className="h-3.5 w-3.5" />{t('admin4.users.pharmacyProfile')}</div>
                  <div className="text-[13px] space-y-1">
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
