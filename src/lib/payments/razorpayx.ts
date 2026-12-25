// RazorpayX payout client — plain fetch, no SDK dependency.
//
// Env (names only; values come from the deployment secret store):
//   RAZORPAYX_KEY_ID / RAZORPAYX_KEY_SECRET   RazorpayX API keys
//     (fall back to RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET — RazorpayX uses
//      the same key pair as the payment gateway on most accounts)
//   RAZORPAYX_ACCOUNT_NUMBER                  source (current) account no.
//
// Fail closed: with no keys / no source account, create throws
// PayoutNotConfigured instead of faking a payout. All amounts are paise.
// A payout is only reported PAID by callers when RazorpayX returns
// status "processed"; "queued"/"processing"/"pending" stay PROCESSING.

export class PayoutNotConfigured extends Error {
  readonly code = 'PAYOUT_NOT_CONFIGURED'
  constructor(
    message = 'RazorpayX is not configured (RAZORPAYX_KEY_ID / RAZORPAYX_KEY_SECRET / RAZORPAYX_ACCOUNT_NUMBER missing)',
  ) {
    super(message)
    this.name = 'PayoutNotConfigured'
  }
}

export class RazorpayXError extends Error {
  readonly code = 'RAZORPAYX_API_ERROR'
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'RazorpayXError'
    this.status = status
  }
}

const API_BASE = 'https://api.razorpay.com/v1'

function credentials(): { keyId: string; keySecret: string; accountNumber: string } {
  const keyId = (process.env.RAZORPAYX_KEY_ID || process.env.RAZORPAY_KEY_ID)?.trim()
  const keySecret = (process.env.RAZORPAYX_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET)?.trim()
  const accountNumber = process.env.RAZORPAYX_ACCOUNT_NUMBER?.trim()
  if (!keyId || !keySecret || !accountNumber) throw new PayoutNotConfigured()
  return { keyId, keySecret, accountNumber }
}

export function isRazorpayXConfigured(): boolean {
  try {
    credentials()
    return true
  } catch {
    return false
  }
}

async function razorpayXFetch(
  path: string,
  init: { method: 'GET' | 'POST'; body?: Record<string, unknown>; idempotencyKey?: string },
): Promise<any> {
  const { keyId, keySecret } = credentials()
  const res = await fetch(`${API_BASE}${path}`, {
    method: init.method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      ...(init.idempotencyKey ? { 'X-Payout-Idempotency': init.idempotencyKey } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    signal: AbortSignal.timeout(20_000),
  })
  const data: any = await res.json().catch(() => null)
  if (!res.ok) {
    const description = data?.error?.description || `RazorpayX request failed (${res.status})`
    throw new RazorpayXError(description, res.status)
  }
  return data
}

export interface RazorpayXPayoutResult {
  id: string
  status: string // queued | pending | processing | processed | reversed | cancelled | rejected
  amountPaise: bigint
}

/**
 * Create a payout to a pharmacy fund account. The fund account itself is
 * created during pharmacy bank onboarding (contact + fund account APIs) —
 * this module never invents bank details; a missing fundAccountId is an
 * explicit error. Idempotency key is mandatory so retries cannot double-pay.
 */
export async function createRazorpayXPayout(input: {
  fundAccountId: string
  amountPaise: bigint | number
  idempotencyKey: string
  referenceId?: string
  narration?: string
  mode?: 'IMPS' | 'NEFT' | 'RTGS' | 'UPI'
}): Promise<RazorpayXPayoutResult> {
  const { accountNumber } = credentials()
  if (!input.fundAccountId?.trim()) throw new RangeError('fundAccountId is required')
  if (!input.idempotencyKey?.trim()) throw new RangeError('idempotencyKey is required')
  const amount = typeof input.amountPaise === 'bigint' ? Number(input.amountPaise) : input.amountPaise
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError(`amountPaise must be a positive integer, got ${input.amountPaise}`)
  }
  const data = await razorpayXFetch('/payouts', {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
    body: {
      account_number: accountNumber,
      fund_account_id: input.fundAccountId,
      amount,
      currency: 'INR',
      mode: input.mode ?? 'IMPS',
      purpose: 'payout',
      queue_if_low_balance: false,
      ...(input.referenceId ? { reference_id: input.referenceId } : {}),
      ...(input.narration ? { narration: input.narration.slice(0, 30) } : {}),
    },
  })
  if (!data?.id) throw new RazorpayXError('RazorpayX payout response missing id', 502)
  return {
    id: String(data.id),
    status: String(data.status || 'pending'),
    amountPaise: BigInt(data.amount ?? amount),
  }
}

export interface RazorpayXContactResult {
  id: string
  name: string
  active: boolean
}

/**
 * Create a RazorpayX contact (the payee identity a fund account hangs
 * off). Audit C-H05: this + createRazorpayXFundAccount are the missing
 * onboarding leg — before, fund accounts had to be made by hand in the
 * dashboard and pasted into the DB. `referenceId` carries our partner
 * id (`pharmacy:<id>` / `doctor:<id>` / `lab:<id>`) so a contact found
 * in the dashboard can be traced back. Fail-closed like payouts: no
 * keys/account => PayoutNotConfigured, nothing is faked.
 */
export async function createRazorpayXContact(input: {
  name: string
  email?: string | null
  phone?: string | null
  referenceId: string
}): Promise<RazorpayXContactResult> {
  if (!input.name?.trim()) throw new RangeError('contact name is required')
  if (!input.referenceId?.trim()) throw new RangeError('referenceId is required')
  const data = await razorpayXFetch('/contacts', {
    method: 'POST',
    body: {
      name: input.name.trim().slice(0, 120),
      ...(input.email?.trim() ? { email: input.email.trim() } : {}),
      ...(input.phone?.trim() ? { contact: input.phone.trim() } : {}),
      type: 'vendor',
      reference_id: input.referenceId.slice(0, 40),
    },
  })
  if (!data?.id) throw new RazorpayXError('RazorpayX contact response missing id', 502)
  return { id: String(data.id), name: String(data.name ?? input.name), active: data.active !== false }
}

export type RazorpayXFundAccountInput =
  | {
      contactId: string
      accountType: 'bank_account'
      accountHolderName: string
      ifsc: string
      accountNumber: string
    }
  | { contactId: string; accountType: 'vpa'; vpaAddress: string }

export interface RazorpayXFundAccountResult {
  id: string
  contactId: string
  accountType: string
  active: boolean
}

/**
 * Create a fund account for a contact. RazorpayX itself dedupes: the
 * same contact + holder + IFSC + account number returns the existing
 * fund account, so a retry after a network failure cannot mint a
 * duplicate payee. The full account number / VPA is sent to RazorpayX
 * only — callers must persist just the returned id + a masked label.
 */
export async function createRazorpayXFundAccount(
  input: RazorpayXFundAccountInput,
): Promise<RazorpayXFundAccountResult> {
  if (!input.contactId?.trim()) throw new RangeError('contactId is required')
  const body: Record<string, unknown> =
    input.accountType === 'bank_account'
      ? {
          contact_id: input.contactId,
          account_type: 'bank_account',
          bank_account: {
            name: input.accountHolderName.trim(),
            ifsc: input.ifsc.trim().toUpperCase(),
            account_number: input.accountNumber.trim(),
          },
        }
      : {
          contact_id: input.contactId,
          account_type: 'vpa',
          vpa: { address: input.vpaAddress.trim() },
        }
  const data = await razorpayXFetch('/fund_accounts', { method: 'POST', body })
  if (!data?.id) throw new RazorpayXError('RazorpayX fund account response missing id', 502)
  return {
    id: String(data.id),
    contactId: String(data.contact_id ?? input.contactId),
    accountType: String(data.account_type ?? input.accountType),
    active: data.active !== false,
  }
}

/** Fetch live payout status (for reconciling PROCESSING payouts). */
export async function getRazorpayXPayout(payoutId: string): Promise<RazorpayXPayoutResult> {
  if (!payoutId?.trim()) throw new RangeError('payoutId is required')
  const data = await razorpayXFetch(`/payouts/${encodeURIComponent(payoutId)}`, { method: 'GET' })
  if (!data?.id) throw new RazorpayXError('RazorpayX payout response missing id', 502)
  return {
    id: String(data.id),
    status: String(data.status || 'pending'),
    amountPaise: BigInt(data.amount ?? 0),
  }
}
