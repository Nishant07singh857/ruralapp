'use client'

// Client side of checkout-fee config (audit D-21): cart/checkout must
// display the SAME fees the server will charge, so they fetch
// GET /api/v1/checkout/fees (public, config-driven) and pass the
// result into buildCheckoutPlan. Until the fetch lands — or if it
// fails — the built-in defaults (which mirror the server defaults)
// are used; the server total remains authoritative either way.

import * as React from 'react'
import { api } from '@/lib/api-client'
import {
  CHECKOUT_DELIVERY_FEE_PAISE,
  CHECKOUT_PLATFORM_FEE_PAISE,
  CHECKOUT_GST_PERCENT,
  type CheckoutPlanFees,
} from '@/lib/checkout-plan'

export const DEFAULT_CLIENT_CHECKOUT_FEES: Required<CheckoutPlanFees> = {
  deliveryFeePaise: CHECKOUT_DELIVERY_FEE_PAISE,
  platformFeePaise: CHECKOUT_PLATFORM_FEE_PAISE,
  freeDeliveryThresholdPaise: 0,
  gstBps: CHECKOUT_GST_PERCENT * 100,
}

function sanePaise(value: unknown, fallback: number, max: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : fallback
}

/** Validate a /checkout/fees payload; garbage fields fall back per-field. */
export function parseCheckoutFees(raw: unknown): Required<CheckoutPlanFees> {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    deliveryFeePaise: sanePaise(r.deliveryFeePaise, DEFAULT_CLIENT_CHECKOUT_FEES.deliveryFeePaise, 100_000),
    platformFeePaise: sanePaise(r.platformFeePaise, DEFAULT_CLIENT_CHECKOUT_FEES.platformFeePaise, 100_000),
    freeDeliveryThresholdPaise: sanePaise(r.freeDeliveryThresholdPaise, 0, 10_000_000),
    gstBps: sanePaise(r.gstBps, DEFAULT_CLIENT_CHECKOUT_FEES.gstBps, 10_000),
  }
}

let cached: Required<CheckoutPlanFees> | null = null
let inFlight: Promise<Required<CheckoutPlanFees>> | null = null

/** Fetch server checkout fees once per page load (shared cart/checkout). */
export function fetchCheckoutFees(): Promise<Required<CheckoutPlanFees>> {
  if (cached) return Promise.resolve(cached)
  if (!inFlight) {
    inFlight = api
      .get<unknown>('/checkout/fees')
      .then((raw) => {
        cached = parseCheckoutFees(raw)
        return cached
      })
      .catch(() => DEFAULT_CLIENT_CHECKOUT_FEES)
      .finally(() => {
        inFlight = null
      })
  }
  return inFlight
}

/** React hook: defaults immediately, server fees once fetched. */
export function useCheckoutFees(): Required<CheckoutPlanFees> {
  const [fees, setFees] = React.useState<Required<CheckoutPlanFees>>(
    () => cached ?? DEFAULT_CLIENT_CHECKOUT_FEES,
  )
  React.useEffect(() => {
    let cancelled = false
    fetchCheckoutFees().then((f) => {
      if (!cancelled) setFees(f)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return fees
}
