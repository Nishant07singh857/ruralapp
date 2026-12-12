'use client'

import dynamic from 'next/dynamic'

const AbhaPanel = dynamic(() => import('./abha').then(m => m.AbhaPanel), { ssr: false })
const InsurancePanel = dynamic(() => import('./insurance').then(m => m.InsurancePanel), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  ShieldCheck, FileText, Pill, Users, Calendar, Loader2, AlertTriangle, Package, Lock,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
function initials(name: string) {
  return name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
}
const REL_COLORS: Record<string, string> = {
  Self: 'bg-secondary text-success',
  Father: 'bg-secondary text-warning',
  Mother: 'bg-destructive/10 text-destructive',
  Spouse: 'bg-secondary text-success',
  Child: 'bg-secondary text-secondary-foreground',
  Other: 'bg-zinc-100 text-zinc-700',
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

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [p, o, f] = await Promise.all([
        api.get<{ items: Prescription[] }>('/prescriptions').catch(() => ({ items: [] })),
        api.get<{ items: Order[] }>('/orders').catch(() => ({ items: [] })),
        api.get<{ items: FamilyMember[] }>('/family-members').catch(() => ({ items: [] })),
      ])
      setPrescriptions((p as any).items || [])
      setOrders((o as any).items || [])
      setMembers((f as any).items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const deliveredOrders = orders.filter((o) => DELIVERED.includes(o.status))
  const medicationHistory = deliveredOrders.flatMap((o) =>
    o.items.map((it) => ({
      ...it,
      orderCode: o.orderCode,
      pharmacyName: o.pharmacy?.name || '',
      createdAt: o.createdAt,
    }))
  )

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <FileText className="h-5 w-5 text-primary" />
          {t('nav.records')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Your health vault — all in one place, under your control.
        </p>
      </div>

      {/* Consent card */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="p-4 flex items-start gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h2 className="font-semibold text-sm">{t('pat.recordsSub')}</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Only you can grant access to your prescription history, medication records, and family data.
              Pharmacies see only the order details you place with them. Doctors see only prescriptions they issue.
              Nothing is shared with third parties.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => setView('consents')}
            >
              <Lock className="h-3.5 w-3.5" />
              {t('consent.manage')}
            </Button>
          </div>
          <Badge variant="outline" className="text-success bg-secondary border-border">
            <ShieldCheck className="h-3 w-3 mr-1" />{t('pat.patientControlled')}</Badge>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList>
          <TabsTrigger value="prescriptions" className="gap-1.5">
            <FileText className="h-3.5 w-3.5" />
            Prescriptions ({prescriptions.length})
          </TabsTrigger>
          <TabsTrigger value="medications" className="gap-1.5">
            <Pill className="h-3.5 w-3.5" />
            Medication ({medicationHistory.length})
          </TabsTrigger>
          <TabsTrigger value="family" className="gap-1.5">
            <Users className="h-3.5 w-3.5" />
            Family ({members.length})
          </TabsTrigger>
        </TabsList>

        {/* Prescriptions tab */}
        <TabsContent value="prescriptions" className="space-y-3">
          {prescriptions.length === 0 ? (
            <EmptyState
              icon={FileText}
              title={t('rx.empty')}
              actionLabel={t('rx.upload')}
              onAction={() => setView('prescriptions')}
            />
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {prescriptions.map((p) => (
                <Card key={p.id}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        <FileText className="h-4 w-4 text-primary" />
                        {p.doctorName || t('pat.unknownDoctor')}
                      </div>
                      <StatusBadge status={p.status} label={t(`rx.status.${p.status}`) || p.status} />
                    </div>
                    {p.issuedAt && (
                      <div className="text-xs text-muted-foreground flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {new Date(p.issuedAt).toLocaleDateString()}
                      </div>
                    )}
                    <div className="text-xs line-clamp-2">
                      {(p.items || []).map((i) => i.medicineName).join(', ') || 'Document-only'}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Medications tab */}
        <TabsContent value="medications" className="space-y-3">
          {medicationHistory.length === 0 ? (
            <EmptyState
              icon={Pill}
              title={t('pat.noMedHistory')}
              message="Once you receive delivered orders, they will appear here as a medication timeline."
              actionLabel={t('home.findMedicine')}
              onAction={() => setView('find-medicine')}
            />
          ) : (
            <Card>
              <CardContent className="p-4 space-y-3">
                <ol className="relative ml-2 space-y-3">
                  {medicationHistory.map((m) => (
                    <li key={m.id} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <span className="h-3 w-3 rounded-full bg-primary ring-2 ring-background" />
                        <span className="w-px bg-border flex-1" />
                      </div>
                      <div className="flex-1 pb-2 -mt-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-medium text-sm">{m.medicineName}</div>
                            <div className="text-[13px] text-muted-foreground">
                              Qty {m.quantity} • <Currency amount={m.price * m.quantity} />
                            </div>
                          </div>
                          <div className="text-right text-[13px] text-muted-foreground">
                            <div>{m.orderCode}</div>
                            <Freshness updatedAt={m.createdAt} />
                          </div>
                        </div>
                        <div className="text-[13px] text-muted-foreground mt-0.5">
                          From {m.pharmacyName}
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
        <TabsContent value="family" className="space-y-3">
          {members.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t('pat.noFamilyAdded')}
              message={t('pat.noFamilyAddedMsg')}
              actionLabel={t('nav.family')}
              onAction={() => setView('family')}
            />
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {members.map((m) => (
                <Card key={m.id}>
                  <CardContent className="p-4 flex items-start gap-3">
                    <Avatar className="h-12 w-12">
                      <AvatarFallback className="bg-primary text-primary-foreground">
                        {initials(m.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{m.name}</div>
                      <div className="flex items-center gap-2 flex-wrap mt-1">
                        <Badge
                          variant="outline"
                          className={`text-[13px] ${REL_COLORS[m.relationship] || REL_COLORS.Other}`}
                        >
                          {m.relationship}
                        </Badge>
                        {m.gender && (
                          <span className="text-[13px] text-muted-foreground capitalize">{m.gender}</span>
                        )}
                      </div>
                      {m.dob && (
                        <div className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                          <Calendar className="h-3 w-3" />
                          {new Date(m.dob).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <div className="flex items-start gap-2 text-[13px] text-muted-foreground rounded-md bg-muted/30 px-3 py-2">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>
          Records are stored securely on Swasth's encrypted servers. Download and export options are coming soon.
          For medical emergencies, call 112.
        </span>
      </div>
      <AbhaPanel />
      <InsurancePanel />
    </div>
  )
}
