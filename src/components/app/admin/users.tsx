'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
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
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Users, RefreshCw, Search, Phone, Mail, Calendar, Stethoscope, Store, HeartPulse,
  ShieldCheck, AlertCircle, User as UserIcon,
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
  PATIENT: 'bg-secondary text-success border-border',
  FAMILY_MEMBER: 'bg-secondary text-success border-border',
  DOCTOR: 'bg-secondary text-success border-border',
  PHARMACY_ADMIN: 'bg-secondary text-warning border-border',
  PHARMACIST: 'bg-secondary text-warning border-border',
  ADMIN: 'bg-destructive/10 text-destructive border-destructive/40',
  SUPER_ADMIN: 'bg-destructive/10 text-destructive border-destructive/40',
  DELIVERY_PARTNER: 'bg-muted text-muted-foreground border-border',
  SUPPORT_AGENT: 'bg-muted text-muted-foreground border-border',
}

function RoleBadge({ role, t }: { role: string; t: (k: string) => string }) {
  const cls = ROLE_TONE[role] || 'bg-muted text-muted-foreground border-border'
  return (
    <Badge variant="outline" className={`${cls} font-medium`}>
      {t(`role.${role}`) || role}
    </Badge>
  )
}

function verificationBadge(status: string) {
  if (status === 'APPROVED') {
    return <Badge variant="outline" className="bg-secondary text-success border-border"><ShieldCheck className="h-3 w-3 mr-1" />Approved</Badge>
  }
  if (status === 'REJECTED') {
    return <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40"><AlertCircle className="h-3 w-3 mr-1" />Rejected</Badge>
  }
  return <Badge variant="outline" className="bg-secondary text-warning border-border"><Calendar className="h-3 w-3 mr-1" />Pending</Badge>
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
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            {t('admin.users')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            All platform users with their role-specific linked entities.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AdminCreateIdButton onCreated={load} />
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} className="min-h-11 rounded-full">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search users"
          />
        </div>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-[200px]" aria-label="Filter by role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="PATIENT">Patients ({roleCounts.PATIENT || 0})</SelectItem>
            <SelectItem value="DOCTOR">Doctors ({roleCounts.DOCTOR || 0})</SelectItem>
            <SelectItem value="PHARMACY_ADMIN">Pharmacy admins ({roleCounts.PHARMACY_ADMIN || 0})</SelectItem>
            <SelectItem value="ADMIN">Admins ({roleCounts.ADMIN || 0})</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Summary tiles */}
      {!loading && !error && users.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card><CardContent className="p-4 bg-muted/30 rounded-lg"><div className="text-xs text-muted-foreground">Total users</div><div className="text-xl font-semibold tabular-nums">{users.length}</div></CardContent></Card>
          <Card><CardContent className="p-4 bg-secondary text-success rounded-lg"><div className="text-xs opacity-80">Patients</div><div className="text-xl font-semibold tabular-nums">{roleCounts.PATIENT || 0}</div></CardContent></Card>
          <Card><CardContent className="p-4 bg-secondary text-success rounded-lg"><div className="text-xs opacity-80">Doctors</div><div className="text-xl font-semibold tabular-nums">{roleCounts.DOCTOR || 0}</div></CardContent></Card>
          <Card><CardContent className="p-4 bg-secondary text-warning rounded-lg"><div className="text-xs opacity-80">Pharmacies</div><div className="text-xl font-semibold tabular-nums">{roleCounts.PHARMACY_ADMIN || 0}</div></CardContent></Card>
        </div>
      )}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search || role !== 'all' ? 'No matching users' : 'No users yet'}
          message={search || role !== 'all' ? 'Try adjusting your filters.' : 'Users will appear here once they sign up.'}
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((u) => (
                    <TableRow
                      key={u.id}
                      onClick={() => openDetail(u)}
                      className="cursor-pointer hover:bg-accent/40"
                    >
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="h-8 w-8 bg-primary/10 text-primary"><AvatarFallback>{initials(u.name) || '?'}</AvatarFallback></Avatar>
                          <span className="font-medium">{u.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{u.email}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{u.phone || '—'}</TableCell>
                      <TableCell><RoleBadge role={u.role} t={t} /></TableCell>
                      <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{new Date(u.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell>
                        <span className="inline-flex flex-wrap gap-1">
                          {u.active ? (
                            <Badge variant="outline" className="bg-secondary text-success border-border">Active</Badge>
                          ) : (
                            <Badge variant="outline" className="bg-muted text-muted-foreground border-border">Inactive</Badge>
                          )}
                          {u.mustChangePassword && (
                            <Badge variant="outline" className="bg-secondary text-warning border-border">{t('adm.createId.pendingBadge')}</Badge>
                          )}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="md:hidden grid gap-3">
            {filtered.map((u) => (
              <Card
                key={u.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(u)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(u)}
                className="cursor-pointer hover:border-primary/40 transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start gap-3">
                    <Avatar className="h-10 w-10 bg-primary/10 text-primary"><AvatarFallback>{initials(u.name) || '?'}</AvatarFallback></Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <UserIcon className="h-3.5 w-3.5 text-muted-foreground" />{u.name}
                      </div>
                      <div className="text-xs text-muted-foreground truncate flex items-center gap-1"><Mail className="h-3 w-3" />{u.email}</div>
                      {u.phone && <div className="text-xs text-muted-foreground truncate flex items-center gap-1"><Phone className="h-3 w-3" />{u.phone}</div>}
                    </div>
                    <RoleBadge role={u.role} t={t} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-1.5 border-t border-border/40">
                    <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{new Date(u.createdAt).toLocaleDateString()}</span>
                    {u.active ? (
                      <Badge variant="outline" className="bg-secondary text-success border-border text-[13px]">Active</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-muted text-muted-foreground border-border text-[13px]">Inactive</Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Avatar className="h-9 w-9 bg-primary/10 text-primary"><AvatarFallback>{selected ? initials(selected.name) : '?'}</AvatarFallback></Avatar>
              <div className="min-w-0">
                <div className="truncate">{selected?.name}</div>
                <DialogDescription className="text-xs">{selected?.email}</DialogDescription>
              </div>
            </DialogTitle>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">Role</div>
                  <div className="mt-1"><RoleBadge role={selected.role} t={t} /></div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Status</div>
                  <div className="mt-1">
                    {selected.active ? (
                      <Badge variant="outline" className="bg-secondary text-success border-border">Active</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-muted text-muted-foreground border-border">Inactive</Badge>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Phone</div>
                  <div className="text-sm">{selected.phone || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Joined</div>
                  <div className="text-sm">{new Date(selected.createdAt).toLocaleString()}</div>
                </div>
              </div>

              {selected.patient && (
                <div className="rounded-lg border border-border bg-secondary p-3">
                  <div className="text-xs font-semibold text-success flex items-center gap-1.5 mb-1">
                    <HeartPulse className="h-3.5 w-3.5" /> Patient profile
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {[selected.patient.city, selected.patient.state, selected.patient.pincode].filter(Boolean).join(', ') || 'No address on file'}
                  </div>
                </div>
              )}

              {selected.doctor && (
                <div className="rounded-lg border border-border bg-secondary p-3">
                  <div className="text-xs font-semibold text-success flex items-center gap-1.5 mb-1">
                    <Stethoscope className="h-3.5 w-3.5" /> Doctor profile
                  </div>
                  <div className="text-xs space-y-1">
                    <div><span className="text-muted-foreground">Specialty:</span> {selected.doctor.specialty}</div>
                    <div><span className="text-muted-foreground">Verification:</span> {verificationBadge(selected.doctor.verificationStatus)}</div>
                    <div><span className="text-muted-foreground">Rating:</span> {selected.doctor.rating?.toFixed(1) || '—'}</div>
                  </div>
                </div>
              )}

              {selected.pharmacy && (
                <div className="rounded-lg border border-border bg-secondary p-3">
                  <div className="text-xs font-semibold text-warning flex items-center gap-1.5 mb-1">
                    <Store className="h-3.5 w-3.5" /> Pharmacy profile
                  </div>
                  <div className="text-xs space-y-1">
                    <div><span className="text-muted-foreground">Name:</span> {selected.pharmacy.name}</div>
                    <div><span className="text-muted-foreground">Verification:</span> {verificationBadge(selected.pharmacy.verificationStatus)}</div>
                    {selected.pharmacy.city && <div><span className="text-muted-foreground">City:</span> {selected.pharmacy.city}</div>}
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
