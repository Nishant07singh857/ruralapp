'use client'

// Delivery partner panel (90-day, partition C): availability toggle
// with live location, real earnings from the payout ledger, and COD
// cash position + deposit declaration. When the ledger/profile tables
// are not migrated yet the API returns 503 SCHEMA_PENDING and this
// panel says so honestly — no mock numbers.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Currency } from '@/components/app/common/states'
import { Wallet, MapPin, Power, Banknote, Star } from 'lucide-react'
import { toast } from 'sonner'

interface AvailabilityView {
  profile: {
    available: boolean
    latitude: number | null
    longitude: number | null
    locationUpdatedAt: string | null
    rating: number
    ratingCount: number
  } | null
  activeDeliveries: number
  codOutstandingPaise: number | null
}

interface EarningsView {
  summary: {
    todayPaise: number
    last7DaysPaise: number
    thisMonthPaise: number
    pendingPaise: number
    paidPaise: number
    deliveries: number
  }
  cod: { outstandingPaise: number; mismatchCount: number; openCount: number }
}

export function PartnerPanel() {
  const [availability, setAvailability] = React.useState<AvailabilityView | null>(null)
  const [earnings, setEarnings] = React.useState<EarningsView | null>(null)
  const [unavailable, setUnavailable] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [depositRupees, setDepositRupees] = React.useState('')

  const load = React.useCallback(async () => {
    try {
      const [a, e] = await Promise.all([
        api.get<AvailabilityView>('/delivery/partner/availability'),
        api.get<EarningsView>('/delivery/earnings'),
      ])
      setAvailability(a)
      setEarnings(e)
      setUnavailable(false)
    } catch (err: any) {
      if (err.code === 'SCHEMA_PENDING') setUnavailable(true)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const toggleAvailability = async () => {
    const goingAvailable = !availability?.profile?.available
    setBusy(true)
    try {
      let coords: { latitude: number; longitude: number } | undefined
      if (goingAvailable) {
        coords = await new Promise((resolve, reject) => {
          if (!navigator.geolocation) return reject(new Error('Location is not available on this device'))
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
            () => reject(new Error('Please allow location to go available')),
            { timeout: 10000 },
          )
        })
      }
      const updated = await api.post<AvailabilityView>('/delivery/partner/availability', {
        available: goingAvailable,
        ...coords,
      })
      setAvailability(updated)
      toast.success(goingAvailable ? 'You are available for deliveries' : 'You are offline')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  const declareDeposit = async () => {
    const rupees = Number(depositRupees)
    if (!Number.isFinite(rupees) || rupees <= 0) {
      toast.error('Enter the deposited amount in rupees')
      return
    }
    setBusy(true)
    try {
      const res = await api.post<{ codOutstandingPaise: number }>('/delivery/cod/deposit', {
        amountPaise: Math.round(rupees * 100),
      })
      toast.success('Deposit declared — admin will verify the cash')
      setDepositRupees('')
      await load()
      void res
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (unavailable) {
    return (
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">
          Earnings and availability are being set up. Your assigned deliveries below still work as before.
        </CardContent>
      </Card>
    )
  }
  if (!availability || !earnings) return null

  const available = !!availability.profile?.available
  const codOutstanding = earnings.cod.outstandingPaise

  return (
    <div className="grid md:grid-cols-2 gap-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Power className="h-4 w-4 text-primary" /> Availability
            <Badge
              variant="outline"
              className={available ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-zinc-600 bg-zinc-50'}
            >
              {available ? 'Available' : 'Offline'}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            <span>Active deliveries: <span className="text-foreground font-medium">{availability.activeDeliveries}</span></span>
            {availability.profile && availability.profile.ratingCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                {availability.profile.rating.toFixed(1)} ({availability.profile.ratingCount})
              </span>
            )}
            {availability.profile?.locationUpdatedAt && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                Location {new Date(availability.profile.locationUpdatedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          <Button className="min-h-12 w-full" variant={available ? 'outline' : 'default'} onClick={toggleAvailability} disabled={busy}>
            {busy ? 'Please wait…' : available ? 'Go offline' : 'Go available (share location)'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Wallet className="h-4 w-4 text-primary" /> Earnings
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-xs text-muted-foreground">Today</div>
              <div className="font-semibold"><Currency amount={earnings.summary.todayPaise} /></div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">This month</div>
              <div className="font-semibold"><Currency amount={earnings.summary.thisMonthPaise} /></div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Pending payout</div>
              <div className="font-semibold"><Currency amount={earnings.summary.pendingPaise} /></div>
            </div>
          </div>
          <div className="flex justify-between border-t pt-2">
            <span className="text-muted-foreground inline-flex items-center gap-1">
              <Banknote className="h-3.5 w-3.5" /> COD cash with you
            </span>
            <span className={`font-medium ${codOutstanding > 0 ? 'text-amber-700' : ''}`}>
              <Currency amount={codOutstanding} />
            </span>
          </div>
          {earnings.cod.mismatchCount > 0 && (
            <p className="text-xs text-rose-700">
              {earnings.cod.mismatchCount} COD entr{earnings.cod.mismatchCount === 1 ? 'y has' : 'ies have'} a
              collected-vs-expected mismatch — admin will review.
            </p>
          )}
          {codOutstanding > 0 && (
            <div className="flex gap-2">
              <Input
                inputMode="decimal"
                placeholder="Deposited ₹"
                value={depositRupees}
                onChange={(e) => setDepositRupees(e.target.value.replace(/[^0-9.]/g, ''))}
                className="min-h-12"
                aria-label="Deposited amount in rupees"
              />
              <Button className="min-h-12" onClick={declareDeposit} disabled={busy}>
                Declare deposit
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
