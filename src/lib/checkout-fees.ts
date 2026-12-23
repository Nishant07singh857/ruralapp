// Checkout fees from config (audit D-21: delivery/platform fees were
// hardcoded in three places). Server is the source of truth:
//   CHECKOUT_DELIVERY_FEE_PAISE            default 3000 (Rs30)
//   CHECKOUT_PLATFORM_FEE_PAISE            default 1000 (Rs10)
//   CHECKOUT_FREE_DELIVERY_THRESHOLD_PAISE default 0 = disabled; when
//     > 0, a pharmacy order whose medicine total reaches it pays no
//     delivery fee (pickup is always delivery-free).
//   CHECKOUT_GST_BPS                       default 500 (5%)
// Invalid env values fall back to the defaults — a typo in the secret
// store must never zero out or explode patient pricing. The client
// reads the same numbers from GET /api/v1/checkout/fees and passes them
// into buildCheckoutPlan, so displayed total == server total.

export interface CheckoutFees {
  deliveryFeePaise: number
  platformFeePaise: number
  freeDeliveryThresholdPaise: number
  gstBps: number
}

export const DEFAULT_CHECKOUT_FEES: CheckoutFees = {
  deliveryFeePaise: 3000,
  platformFeePaise: 1000,
  freeDeliveryThresholdPaise: 0,
  gstBps: 500,
}

function envPaise(name: string, fallback: number, max: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : fallback
}

export function checkoutFeesFromEnv(): CheckoutFees {
  return {
    deliveryFeePaise: envPaise(
      'CHECKOUT_DELIVERY_FEE_PAISE',
      DEFAULT_CHECKOUT_FEES.deliveryFeePaise,
      100_000,
    ),
    platformFeePaise: envPaise(
      'CHECKOUT_PLATFORM_FEE_PAISE',
      DEFAULT_CHECKOUT_FEES.platformFeePaise,
      100_000,
    ),
    freeDeliveryThresholdPaise: envPaise(
      'CHECKOUT_FREE_DELIVERY_THRESHOLD_PAISE',
      DEFAULT_CHECKOUT_FEES.freeDeliveryThresholdPaise,
      10_000_000,
    ),
    gstBps: envPaise('CHECKOUT_GST_BPS', DEFAULT_CHECKOUT_FEES.gstBps, 10000),
  }
}

/** Delivery fee for one pharmacy order (paise, BigInt for money paths). */
export function deliveryFeeForOrderPaise(
  fees: CheckoutFees,
  fulfilmentType: string,
  medicineTotalPaise: bigint,
): bigint {
  if (fulfilmentType === 'PICKUP') return 0n
  if (
    fees.freeDeliveryThresholdPaise > 0 &&
    medicineTotalPaise >= BigInt(fees.freeDeliveryThresholdPaise)
  ) {
    return 0n
  }
  return BigInt(fees.deliveryFeePaise)
}

/** GST on the medicine total at the configured rate, integer-exact. */
export function checkoutGstPaise(fees: CheckoutFees, medicineTotalPaise: bigint): bigint {
  const numerator = medicineTotalPaise * BigInt(fees.gstBps)
  const quotient = numerator / 10000n
  const remainder = numerator % 10000n
  return remainder * 2n >= 10000n ? quotient + 1n : quotient
}
