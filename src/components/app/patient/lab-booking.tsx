'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import {
  ArrowLeft, Beaker, Droplet, Clock, FlaskConical, Loader2, Home, MapPin, FileText,
} from 'lucide-react'
import {
  LoadingState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface Lab {
  id: string
  name: string
  address: string
  city: string | null
  homeCollection: boolean
  verificationStatus: string
}

interface LabTest {
  id: string
  name: string
  category: string
  description: string | null
  price: number
  fastingRequired: boolean
  reportTime: string | null
  sampleType: string | null
  labId: string
  lab?: Lab
}

export function LabBookingView() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const testId = viewParams.testId

  const [test, setTest] = React.useState<LabTest | null>(null)
  const [lab, setLab] = React.useState<Lab | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [scheduledDate, setScheduledDate] = React.useState('')
  const [scheduledTime, setScheduledTime] = React.useState('09:00')
  const [homeCollection, setHomeCollection] = React.useState(true)
  const [address, setAddress] = React.useState('')
  const [pincode, setPincode] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!testId) {
      setError('No test selected')
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      // First find the test by iterating labs detail; cheaper: hit /labs and
      // /labs/{id}/tests — but we don't know labId from viewParams only.
      // Approach: use GET /labs (verified) then for each lab fetch tests until found.
      // Simpler: pass labId too in viewParams.
      const labId = viewParams.labId
      if (!labId) {
        setError('No lab selected')
        setLoading(false)
        return
      }
      const data = await api.get<{ lab: Lab; tests: LabTest[] }>(`/labs/${labId}`)
      setLab(data.lab)
      const found = (data.tests || []).find((x) => x.id === testId) || null
      if (!found) {
        setError('Test not found in this lab')
      } else {
        setTest({ ...found, lab: data.lab })
        if (data.lab.homeCollection) setHomeCollection(true)
        else setHomeCollection(false)
      }
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [testId, viewParams.labId])

  React.useEffect(() => { load() }, [load])

  const handleSubmit = async () => {
    if (!test || !lab) return
    if (!scheduledDate) {
      toast.error('Please pick a date')
      return
    }
    const fullIso = new Date(`${scheduledDate}T${scheduledTime}:00`).toISOString()
    if (Number.isNaN(new Date(fullIso).getTime())) {
      toast.error('Invalid date/time')
      return
    }
    if (homeCollection && !address.trim()) {
      toast.error('Address is required for home collection')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post<{ order: any }>('/lab-orders', {
        testId: test.id,
        scheduledAt: fullIso,
        homeCollection,
        address: homeCollection ? address.trim() : null,
        pincode: pincode.trim() || null,
      })
      toast.success(t('lab.booked'), {
        description: `${test.name} • ${res.order?.orderCode || 'Order placed'}`,
      })
      setView('lab-orders', { id: res.order?.id })
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={() => setView('labs')} />

  return (
    <div className="space-y-4 pb-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setView('labs')}
          aria-label={t('common.back')}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <FlaskConical className="h-5 w-5 text-teal-700" />
          {t('lab.bookTestTitle')}
        </h1>
      </div>

      {test && (
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                <Beaker className="h-5 w-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{test.name}</div>
                <div className="text-[11px] text-muted-foreground capitalize">{test.category}</div>
                {test.description && (
                  <div className="text-xs text-muted-foreground mt-1">{test.description}</div>
                )}
              </div>
              <div className="text-right">
                <div className="text-xs text-muted-foreground">{t('lab.price')}</div>
                <div className="text-base font-semibold"><Currency amount={test.price} /></div>
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-md bg-muted/40 p-2">
                <Droplet className="h-4 w-4 mx-auto text-rose-600" />
                <div className="text-[10px] text-muted-foreground mt-0.5">{t('lab.sampleType')}</div>
                <div className="text-xs font-medium capitalize">{test.sampleType || '—'}</div>
              </div>
              <div className={`rounded-md p-2 ${test.fastingRequired ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                <Clock className="h-4 w-4 mx-auto" />
                <div className="text-[10px] mt-0.5">{test.fastingRequired ? t('lab.fastingRequired') : t('lab.fastingNotRequired')}</div>
              </div>
              <div className="rounded-md bg-muted/40 p-2">
                <FileText className="h-4 w-4 mx-auto text-teal-700" />
                <div className="text-[10px] text-muted-foreground mt-0.5">{t('lab.reportTime')}</div>
                <div className="text-xs font-medium">{test.reportTime || '—'}</div>
              </div>
            </div>

            {lab && (
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <FlaskConical className="h-3.5 w-3.5 text-teal-700" />
                {lab.name}
                <span className="text-muted-foreground/70">•</span>
                <MapPin className="h-3.5 w-3.5" />
                <span className="truncate">{lab.address}{lab.city ? `, ${lab.city}` : ''}</span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="lab-date">{t('lab.scheduledAt')}</Label>
              <Input
                id="lab-date"
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lab-time">Time</Label>
              <Input
                id="lab-time"
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                min="07:00"
                max="20:00"
              />
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-lg border border-border/60 p-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-sm font-medium flex items-center gap-1.5">
                <Home className="h-4 w-4 text-teal-700" />
                {t('lab.homeCollectionToggle')}
              </div>
              <div className="text-[11px] text-muted-foreground">{t('lab.homeCollectionHint')}</div>
            </div>
            <Switch
              checked={homeCollection}
              onCheckedChange={setHomeCollection}
              disabled={!lab?.homeCollection}
              aria-label={t('lab.homeCollectionToggle')}
            />
          </div>
          {!lab?.homeCollection && (
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5">
              This lab does not offer home collection. Please visit the lab in person.
            </div>
          )}

          {homeCollection && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="lab-address">{t('lab.address')}</Label>
                <Input
                  id="lab-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Flat / House no, street, area"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lab-pincode">{t('lab.pincode')}</Label>
                <Input
                  id="lab-pincode"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="6-digit pincode"
                  inputMode="numeric"
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs text-muted-foreground">{t('lab.price')}</div>
          <div className="text-xl font-semibold"><Currency amount={test?.price || 0} /></div>
        </div>
        <Button onClick={handleSubmit} disabled={submitting} className="min-w-32">
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
          {t('lab.confirmBooking')}
        </Button>
      </div>
    </div>
  )
}
