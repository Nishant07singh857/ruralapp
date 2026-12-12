'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog'
import {
  ShieldCheck, ShieldAlert, PlusCircle, RefreshCw, Calendar, User, Stethoscope, Store, FlaskConical, Users,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { PrivacyRightsPanel } from './privacy-rights'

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

const STATUS_COLOR: Record<string, string> = {
  ACTIVE: 'bg-secondary text-success border-border',
  REVOKED: 'bg-destructive/10 text-destructive border-destructive/40',
  EXPIRED: 'bg-secondary text-warning border-border',
}

export function ConsentsView() {
  const t = useT()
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

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Consent[] }>('/consents')
      setConsents(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadGrantees = React.useCallback(async () => {
    try {
      const [d, f, p, l] = await Promise.all([
        api.get<{ items: DoctorLite[] }>('/doctors').catch(() => ({ items: [] })),
        api.get<{ items: FamilyLite[] }>('/family-members').catch(() => ({ items: [] })),
        api.get<{ items: PharmacyLite[] }>('/pharmacies?verifiedOnly=true').catch(() => ({ items: [] })),
        api.get<{ items: LabLite[] }>('/labs?verifiedOnly=true').catch(() => ({ items: [] })),
      ])
      setDoctors((d as any).items || [])
      setFamily((f as any).items || [])
      setPharmacies((p as any).items || [])
      setLabs((l as any).items || [])
    } catch {
      // silent
    }
  }, [])

  React.useEffect(() => { load(); loadGrantees() }, [load, loadGrantees])

  const resetForm = () => {
    setGranteeType('DOCTOR')
    setGranteeId('')
    setScope('HEALTH_RECORDS')
    setExpiresAt('')
  }

  const granteeOptions = React.useMemo(() => {
    if (granteeType === 'DOCTOR') return doctors.map((d) => ({ id: d.id, name: `${d.user?.name || 'Doctor'} — ${d.specialty}` }))
    if (granteeType === 'FAMILY_MEMBER') return family.map((m) => ({ id: m.id, name: `${m.name} (${m.relationship})` }))
    if (granteeType === 'PHARMACY') return pharmacies.map((p) => ({ id: p.id, name: p.name }))
    if (granteeType === 'LAB') return labs.map((l) => ({ id: l.id, name: l.name }))
    return []
  }, [granteeType, doctors, family, pharmacies, labs])

  const submit = async () => {
    if (!granteeId) {
      toast.error(t('pat.pickGrantee'))
      return
    }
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
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  const confirmRevoke = async () => {
    if (!revokeId) return
    try {
      await api.del(`/consents/${revokeId}`)
      toast.success(t('consent.revoked'))
      setRevokeId(null)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            {t('consent.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('consent.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button size="sm" onClick={() => { resetForm(); setGrantOpen(true) }}>
            <PlusCircle className="h-4 w-4" />
            {t('consent.grant')}
          </Button>
        </div>
      </div>

      <PrivacyRightsPanel consents={consents} reload={load} />

      {/* Educational card */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="p-4 flex items-start gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h2 className="font-semibold text-sm">{t('consent.educationTitle')}</h2>
            <p className="text-xs text-muted-foreground mt-1">{t('consent.educationBody')}</p>
          </div>
        </CardContent>
      </Card>

      {consents.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={t('consent.empty')}
          message={t('consent.subtitle')}
          actionLabel={t('consent.grant')}
          onAction={() => { resetForm(); setGrantOpen(true) }}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {consents.map((c) => {
            const Icon = GRANTEE_ICON[c.granteeType as GranteeType] || User
            const statusKey = c.liveStatus || c.status
            return (
              <Card key={c.id} className={c.liveStatus === 'REVOKED' || c.liveStatus === 'EXPIRED' ? 'opacity-70' : ''}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{c.granteeName}</div>
                      <div className="text-xs text-muted-foreground">{t(`consent.type.${c.granteeType}`)}</div>
                    </div>
                    <Badge variant="outline" className={`text-[13px] ${STATUS_COLOR[statusKey] || ''}`}>
                      {t(`consent.${statusKey === 'ACTIVE' ? 'active' : statusKey === 'REVOKED' ? 'revokedBadge' : 'expiredBadge'}`)}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    <Badge variant="outline" className="text-[13px] bg-muted/40">
                      {t(`consent.scope.${c.scope}`)}
                    </Badge>
                  </div>

                  <div className="space-y-1 text-[13px] text-muted-foreground pt-1 border-t border-border/40">
                    <div className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {t('consent.grantedOn')} {new Date(c.grantedAt).toLocaleDateString()}
                    </div>
                    {c.expiresAt && (
                      <div className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {t('consent.expiresOn')} {new Date(c.expiresAt).toLocaleDateString()}
                      </div>
                    )}
                    {c.revokedAt && (
                      <div className="flex items-center gap-1 text-destructive">
                        <ShieldAlert className="h-3 w-3" />
                        {t('consent.revoked')} {new Date(c.revokedAt).toLocaleDateString()}
                      </div>
                    )}
                  </div>

                  {c.liveStatus === 'ACTIVE' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => setRevokeId(c.id)}
                    >
                      {t('consent.revoke')}
                    </Button>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Grant dialog */}
      <Dialog open={grantOpen} onOpenChange={(o) => { setGrantOpen(o); if (!o) resetForm() }}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              {t('consent.grant')}
            </DialogTitle>
            <DialogDescription>{t('consent.subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t('consent.granteeType')}</Label>
              <Select value={granteeType} onValueChange={(v) => { setGranteeType(v as GranteeType); setGranteeId('') }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {GRANTEE_TYPES.map((gt) => (
                    <SelectItem key={gt} value={gt}>{t(`consent.type.${gt}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>{t('consent.grantee')}</Label>
              {granteeOptions.length === 0 ? (
                <div className="text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                  No {t(`consent.type.${granteeType}`).toLowerCase()}s available.
                </div>
              ) : (
                <Select value={granteeId} onValueChange={setGranteeId}>
                  <SelectTrigger><SelectValue placeholder={t('consent.grantee')} /></SelectTrigger>
                  <SelectContent>
                    {granteeOptions.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>{t('consent.scope')}</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as Scope)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SCOPES.map((s) => (
                    <SelectItem key={s} value={s}>{t(`consent.scope.${s}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>{t('consent.expiry')}</Label>
              <Input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
              <p className="text-[13px] text-muted-foreground">{t('consent.expiryHint')}</p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => { setGrantOpen(false); resetForm() }}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submit} disabled={submitting || !granteeId}>
              {submitting ? t('common.loading') : t('consent.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke confirm */}
      <AlertDialog open={!!revokeId} onOpenChange={(o) => !o && setRevokeId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('consent.confirmRevoke')}</AlertDialogTitle>
            <AlertDialogDescription>{t('consent.confirmRevokeDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRevoke} className="bg-destructive hover:bg-destructive/10">
              {t('consent.revoke')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Footer notice */}
      <div className="text-[13px] text-muted-foreground">
        <Freshness updatedAt={new Date().toISOString()} /> — Audit logs capture every consent grant / revoke.
      </div>
    </div>
  )
}
