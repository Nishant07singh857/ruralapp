'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Stethoscope, Star, Calendar, Loader2, ShieldCheck, Languages, Award, BookOpen } from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface Doctor {
  id: string
  specialty: string
  qualification: string | null
  registrationNumber: string | null
  experienceYears: number
  consultationFee: number
  languages: string | null
  rating: number
  verificationStatus: string
  user: { name: string; avatarUrl: string | null }
}

const TIME_SLOTS = [
  '09:00 AM', '10:00 AM', '11:00 AM', '12:00 PM',
  '02:00 PM', '03:00 PM', '04:00 PM', '05:00 PM',
]

export function DoctorsView() {
  const t = useT()
  const [doctors, setDoctors] = React.useState<Doctor[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [openDoc, setOpenDoc] = React.useState<Doctor | null>(null)
  const [open, setOpen] = React.useState(false)
  const [date, setDate] = React.useState('')
  const [slot, setSlot] = React.useState('')
  const [reason, setReason] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Doctor[] }>('/doctors')
      setDoctors(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openBooking = (d: Doctor) => {
    setOpenDoc(d)
    setDate('')
    setSlot('')
    setReason('')
    setOpen(true)
  }

  const handleSubmit = () => {
    if (!date || !slot) {
      toast.error('Please pick a date and time slot')
      return
    }
    setSubmitting(true)
    // No backend call for V2 scope — simulate success
    setTimeout(() => {
      setSubmitting(false)
      setOpen(false)
      toast.success('Appointment request sent', {
        description: `${openDoc?.user.name} • ${date} ${slot}`,
      })
    }, 700)
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <Stethoscope className="h-5 w-5 text-primary" />
          {t('nav.doctors')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Verified doctors for digital consultations and e-prescriptions.
        </p>
      </div>

      {doctors.length === 0 ? (
        <EmptyState
          icon={Stethoscope}
          title="No doctors available"
          message="Verified doctors will appear here soon. Please check back later."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctors.map((d) => {
            const langs = d.languages ? d.languages.split(',').map((s) => s.trim()).filter(Boolean) : []
            return (
              <Card key={d.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 text-base font-semibold">
                      {d.user.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{d.user.name}</div>
                      <div className="text-xs text-muted-foreground">{d.specialty}</div>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {d.verificationStatus === 'APPROVED' && (
                          <Badge variant="outline" className="text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200 px-1 py-0">
                            <ShieldCheck className="h-2.5 w-2.5 mr-0.5" />
                            Verified
                          </Badge>
                        )}
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-600">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                          <span className="font-medium">{d.rating.toFixed(1)}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {d.qualification && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <Award className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{d.qualification}</span>
                      </div>
                    )}
                    {d.experienceYears > 0 && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <BookOpen className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{d.experienceYears} year{d.experienceYears > 1 ? 's' : ''} experience</span>
                      </div>
                    )}
                    {d.registrationNumber && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>Reg. {d.registrationNumber}</span>
                      </div>
                    )}
                    {langs.length > 0 && (
                      <div className="flex items-start gap-1.5 text-muted-foreground">
                        <Languages className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{langs.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border/40">
                    <div>
                      <div className="text-xs text-muted-foreground">Consultation</div>
                      <div className="font-semibold"><Currency amount={d.consultationFee} /></div>
                    </div>
                    <Button size="sm" onClick={() => openBooking(d)}>
                      <Calendar className="h-3.5 w-3.5" />
                      Book consultation
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Booking dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Stethoscope className="h-5 w-5 text-primary" />
              Book consultation
            </DialogTitle>
            <DialogDescription>
              {openDoc ? (
                <span>
                  {openDoc.user.name} • {openDoc.specialty} •{' '}
                  <Currency amount={openDoc.consultationFee} />
                </span>
              ) : (
                'Loading…'
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="appt-date">Preferred date</Label>
              <Input
                id="appt-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Time slot</Label>
              <Select value={slot} onValueChange={setSlot}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a slot" />
                </SelectTrigger>
                <SelectContent>
                  {TIME_SLOTS.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="appt-reason">Reason for visit</Label>
              <Textarea
                id="appt-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly describe symptoms or reason"
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calendar className="h-4 w-4" />}
              Request appointment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
