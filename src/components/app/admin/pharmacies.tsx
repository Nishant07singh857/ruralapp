'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api, paiseOf } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { AdminLicenceQueue } from './licences'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Store, RefreshCw, ShieldCheck, AlertCircle, MapPin, Star, FileBadge, Calendar, User,
  Package, CheckCircle2, XCircle, Loader2,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface PharmacyOwner {
  id: string
  name: string
  email: string
  phone?: string | null
}

interface Pharmacy {
  id: string
  name: string
  ownerName?: string | null
  address: string
  pincode?: string | null
  city?: string | null
  state?: string | null
  drugLicenseNumber?: string | null
  operatingHours?: string | null
  serviceRadiusKm: number
  rating: number
  verificationStatus: string
  verifiedAt?: string | null
  createdAt: string
  user?: PharmacyOwner | null
}

interface InventoryRow {
  id: string
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  expiryDate?: string | null
  batchNumber?: string | null
  medicine?: { name: string; manufacturer?: string | null; category?: string | null } | null
}

interface PharmacyDetail {
  pharmacy: Pharmacy
  inventory: InventoryRow[]
  summary: {
    totalSkus: number
    inStock: number
    lowStock: number
    nearExpiry: number
  }
}

type TabKey = 'all' | 'PENDING' | 'APPROVED' | 'REJECTED'

function verificationBadge(status: string) {
  if (status === 'APPROVED') {
    return (
      <Badge variant="outline" className="bg-secondary text-success border-border font-medium">
        <ShieldCheck className="h-3 w-3 mr-1" />Approved
      </Badge>
    )
  }
  if (status === 'REJECTED') {
    return (
      <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 font-medium">
        <AlertCircle className="h-3 w-3 mr-1" />Rejected
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="bg-secondary text-warning border-border font-medium">
      <Calendar className="h-3 w-3 mr-1" />Pending
    </Badge>
  )
}

export function AdminPharmacies() {
  const t = useT()

  const [pharmacies, setPharmacies] = React.useState<Pharmacy[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [tab, setTab] = React.useState<TabKey>('all')

  const [detailOpen, setDetailOpen] = React.useState(false)
  const [detailLoading, setDetailLoading] = React.useState(false)
  const [detail, setDetail] = React.useState<PharmacyDetail | null>(null)

  const [verifying, setVerifying] = React.useState<Pharmacy | null>(null)
  const [rejecting, setRejecting] = React.useState<Pharmacy | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Pharmacy[]; total: number }>('/admin/pharmacies')
      setPharmacies(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = pharmacies.filter((p) => tab === 'all' ? true : p.verificationStatus === tab)

  const openDetail = async (p: Pharmacy) => {
    setDetailOpen(true)
    setDetail(null)
    setDetailLoading(true)
    try {
      const data = await api.get<PharmacyDetail>(`/pharmacies/${p.id}`)
      setDetail(data)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setDetailLoading(false)
    }
  }

  const submitVerify = async (p: Pharmacy, status: 'APPROVED' | 'REJECTED') => {
    setSubmitting(true)
    try {
      await api.post(`/admin/pharmacies/${p.id}/verify`, { status })
      toast.success(status === 'APPROVED' ? `${p.name} approved` : `${p.name} rejected`)
      // Update local state
      setPharmacies((prev) => prev.map((x) =>
        x.id === p.id ? { ...x, verificationStatus: status, verifiedAt: status === 'APPROVED' ? new Date().toISOString() : null } : x
      ))
      setVerifying(null)
      setRejecting(null)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  const counts = {
    all: pharmacies.length,
    PENDING: pharmacies.filter((p) => p.verificationStatus === 'PENDING').length,
    APPROVED: pharmacies.filter((p) => p.verificationStatus === 'APPROVED').length,
    REJECTED: pharmacies.filter((p) => p.verificationStatus === 'REJECTED').length,
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            {t('admin.pharmacies')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review and verify pharmacy registrations across the network.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      <AdminLicenceQueue />

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <TabsList>
          <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
          <TabsTrigger value="PENDING">Pending ({counts.PENDING})</TabsTrigger>
          <TabsTrigger value="APPROVED">Approved ({counts.APPROVED})</TabsTrigger>
          <TabsTrigger value="REJECTED">Rejected ({counts.REJECTED})</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Store}
          title={tab === 'PENDING' ? 'No pending verifications' : tab === 'all' ? 'No pharmacies yet' : `No ${tab.toLowerCase()} pharmacies`}
          message={tab === 'PENDING' ? 'All registered pharmacies have been reviewed.' : 'Pharmacies will appear here once they register.'}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <Card
              key={p.id}
              role="button"
              tabIndex={0}
              onClick={() => openDetail(p)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(p)}
              className={`cursor-pointer hover:shadow-sm transition ${p.verificationStatus === 'PENDING' ? 'border-border' : ''}`}
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate flex items-center gap-1.5">
                      <Store className="h-3.5 w-3.5 text-primary" />{p.name}
                    </div>
                    <div className="text-xs text-muted-foreground truncate flex items-center gap-1 mt-0.5">
                      <User className="h-3 w-3" />
                      {p.ownerName || p.user?.name || 'Unknown owner'}
                    </div>
                  </div>
                  {verificationBadge(p.verificationStatus)}
                </div>

                <div className="space-y-1 text-xs">
                  <div className="text-muted-foreground flex items-start gap-1.5">
                    <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                    <span className="line-clamp-2">{p.address}{p.city ? `, ${p.city}` : ''}{p.pincode ? ` — ${p.pincode}` : ''}</span>
                  </div>
                  {p.drugLicenseNumber && (
                    <div className="text-muted-foreground flex items-center gap-1.5">
                      <FileBadge className="h-3 w-3 shrink-0" /> License: {p.drugLicenseNumber}
                    </div>
                  )}
                  {p.verifiedAt && (
                    <div className="text-muted-foreground flex items-center gap-1.5">
                      <Calendar className="h-3 w-3 shrink-0" /> Verified {new Date(p.verifiedAt).toLocaleDateString()}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-border/40">
                  <div className="flex items-center gap-1 text-xs">
                    {p.rating > 0 ? (
                      <span className="inline-flex items-center gap-0.5 text-warning">
                        <Star className="h-3 w-3 fill-[#b7e26b] text-[#b7e26b]" />
                        {p.rating.toFixed(1)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">No rating</span>
                    )}
                    <span className="text-muted-foreground">• {p.serviceRadiusKm} km radius</span>
                  </div>
                </div>

                {p.verificationStatus === 'PENDING' && (
                  <div className="flex items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      className="flex-1 h-8"
                      onClick={(e) => { e.stopPropagation(); setVerifying(p) }}
                      disabled={submitting}
                      aria-label={`Approve ${p.name}`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('admin.approve')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 h-8 border-destructive/40 text-destructive hover:bg-destructive/10"
                      onClick={(e) => { e.stopPropagation(); setRejecting(p) }}
                      disabled={submitting}
                      aria-label={`Reject ${p.name}`}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('admin.reject')}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="h-5 w-5 text-primary" />
              {detail?.pharmacy.name || 'Pharmacy details'}
            </DialogTitle>
            <DialogDescription>Full registration and inventory snapshot.</DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading details…
            </div>
          ) : detail ? (
            <div className="space-y-4">
              {/* Pharmacy info */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-border/60 p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-muted-foreground">Owner</div>
                  <div className="text-sm">{detail.pharmacy.ownerName || detail.pharmacy.user?.name || '—'}</div>
                  <div className="text-xs text-muted-foreground">{detail.pharmacy.user?.email}</div>
                  {detail.pharmacy.user?.phone && <div className="text-xs text-muted-foreground">{detail.pharmacy.user.phone}</div>}
                </div>
                <div className="rounded-lg border border-border/60 p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-muted-foreground">Verification</div>
                  <div>{verificationBadge(detail.pharmacy.verificationStatus)}</div>
                  {detail.pharmacy.verifiedAt && (
                    <div className="text-xs text-muted-foreground">Verified on {new Date(detail.pharmacy.verifiedAt).toLocaleString()}</div>
                  )}
                </div>
                <div className="rounded-lg border border-border/60 p-3 space-y-1 sm:col-span-2">
                  <div className="text-xs font-semibold text-muted-foreground">Address</div>
                  <div className="text-sm flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>
                      {detail.pharmacy.address}
                      {[detail.pharmacy.city, detail.pharmacy.state, detail.pharmacy.pincode].filter(Boolean).join(', ')}
                    </span>
                  </div>
                  {detail.pharmacy.drugLicenseNumber && (
                    <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1">
                      <FileBadge className="h-3 w-3" /> Drug license: {detail.pharmacy.drugLicenseNumber}
                    </div>
                  )}
                  {detail.pharmacy.operatingHours && (
                    <div className="text-xs text-muted-foreground mt-1">Hours: {detail.pharmacy.operatingHours}</div>
                  )}
                </div>
              </div>

              {/* Inventory summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg border border-border/60 p-3 bg-muted/30">
                  <div className="text-xs text-muted-foreground">Total SKUs</div>
                  <div className="text-lg font-semibold tabular-nums">{detail.summary.totalSkus}</div>
                </div>
                <div className="rounded-lg border border-border/60 p-3 bg-secondary text-success">
                  <div className="text-xs opacity-80">In stock</div>
                  <div className="text-lg font-semibold tabular-nums">{detail.summary.inStock}</div>
                </div>
                <div className="rounded-lg border border-border/60 p-3 bg-secondary text-warning">
                  <div className="text-xs opacity-80">Low stock</div>
                  <div className="text-lg font-semibold tabular-nums">{detail.summary.lowStock}</div>
                </div>
                <div className="rounded-lg border border-border/60 p-3 bg-destructive/10 text-destructive">
                  <div className="text-xs opacity-80">Near expiry</div>
                  <div className="text-lg font-semibold tabular-nums">{detail.summary.nearExpiry}</div>
                </div>
              </div>

              {/* Inventory list */}
              {detail.inventory.length > 0 && (
                <div className="rounded-lg border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Medicine</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Price</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Expiry</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detail.inventory.slice(0, 20).map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell>
                            <div className="font-medium text-sm">{inv.medicine?.name || 'Unknown'}</div>
                            {inv.medicine?.manufacturer && <div className="text-[13px] text-muted-foreground">{inv.medicine.manufacturer}</div>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-sm">{inv.quantity}</TableCell>
                          <TableCell className="text-right tabular-nums text-sm">{formatINR(paiseOf(inv.sellingPrice))}</TableCell>
                          <TableCell><StatusBadge status={inv.availabilityStatus} /></TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {inv.expiryDate ? new Date(inv.expiryDate).toLocaleDateString() : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {detail.inventory.length > 20 && (
                    <div className="text-xs text-muted-foreground text-center py-2 border-t">
                      Showing 20 of {detail.inventory.length} inventory items
                    </div>
                  )}
                </div>
              )}

              {detail.pharmacy.verificationStatus === 'PENDING' && (
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => {
                      setDetailOpen(false)
                      setVerifying(detail.pharmacy)
                    }}
                    disabled={submitting}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {t('admin.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 border-destructive/40 text-destructive hover:bg-destructive/10"
                    onClick={() => {
                      setDetailOpen(false)
                      setRejecting(detail.pharmacy)
                    }}
                    disabled={submitting}
                  >
                    <XCircle className="h-4 w-4" />
                    {t('admin.reject')}
                  </Button>
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approve confirmation */}
      <AlertDialog open={!!verifying} onOpenChange={(o) => !submitting && setVerifying(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-success" />
              Approve pharmacy
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to approve <strong>{verifying?.name}</strong>?
              The pharmacy will be live and able to receive orders immediately. The owner will be notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => verifying && submitVerify(verifying, 'APPROVED')}
              disabled={submitting}
              className="bg-secondary hover:bg-secondary text-white"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {t('admin.approve')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reject confirmation */}
      <AlertDialog open={!!rejecting} onOpenChange={(o) => !submitting && setRejecting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-destructive" />
              Reject pharmacy
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to reject <strong>{rejecting?.name}</strong>?
              The pharmacy will not be able to operate on the platform. The owner will be notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => rejecting && submitVerify(rejecting, 'REJECTED')}
              disabled={submitting}
              className="bg-destructive hover:bg-destructive/10 text-white"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              {t('admin.reject')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
