// RazorpayX fund-account onboarding for payout partners (audit C-H05).
//
// One flow for PHARMACY / DOCTOR / LAB: validate bank/VPA details,
// create (or reuse) the RazorpayX contact, create the fund account,
// persist ONLY the provider ids + a masked label. The full account
// number / VPA is never written to the DB, never logged, never audited.
//
// State machine on the partner row (payoutOnboardingStatus):
//   NOT_STARTED -> CONTACT_CREATED -> ONBOARDED
//        \-> FAILED (provider/validation error; safe to retry — the
//            stored contact id is reused and RazorpayX dedupes an
//            identical fund account, so retries cannot double-create)
// Replacing an ONBOARDED account is a sensitive admin action: it needs
// replace=true (route enforces MFA + typed confirm + reason + audit).
// Without RazorpayX keys everything fails closed (PayoutNotConfigured)
// and the partner row is left untouched.
//
// Money-destination controls:
//  - Only verificationStatus=APPROVED partners may be onboarded (a
//    PENDING/REJECTED partner must never gain a payout destination).
//  - payoutOnboardedBy/At record WHO pointed the money destination
//    where and when. Settlement approve then enforces maker-checker
//    cooling-off (payoutOnboardingCoolingOffVerdict): the admin who
//    onboarded/replaced the account cannot approve a payout to it
//    until the cooling-off window passes — a different admin may
//    approve immediately. This closes the single-admin
//    onboard-my-own-account-then-pay-it path without deadlocking a
//    one-admin deployment forever.

import {
  createRazorpayXContact,
  createRazorpayXFundAccount,
  PayoutNotConfigured,
} from '@/lib/payments/razorpayx'

export type PayoutPartnerType = 'PHARMACY' | 'DOCTOR' | 'LAB'

export const PAYOUT_PARTNER_TYPES: readonly PayoutPartnerType[] = ['PHARMACY', 'DOCTOR', 'LAB']

export function isPayoutPartnerType(v: unknown): v is PayoutPartnerType {
  return typeof v === 'string' && (PAYOUT_PARTNER_TYPES as readonly string[]).includes(v)
}

export class PayoutOnboardingError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'PayoutOnboardingError'
    this.code = code
  }
}

export interface PayoutAccountInput {
  accountHolderName: string
  /** Exactly one of bank / vpa. */
  bank?: { accountNumber: string; ifsc: string } | null
  vpa?: string | null
  email?: string | null
  phone?: string | null
}

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
const ACCOUNT_NUMBER_RE = /^[A-Za-z0-9]{5,35}$/
const VPA_RE = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,63}$/

/** Validate + normalise; throws PayoutOnboardingError, never echoes secrets. */
export function validatePayoutAccount(input: PayoutAccountInput): {
  accountHolderName: string
  accountType: 'BANK' | 'VPA'
  masked: string
  ifsc: string | null
  bank: { accountNumber: string; ifsc: string } | null
  vpa: string | null
} {
  const name = (input.accountHolderName || '').trim()
  if (name.length < 3 || name.length > 120) {
    throw new PayoutOnboardingError('INVALID_ACCOUNT_HOLDER', 'Account holder name must be 3-120 characters.')
  }
  const hasBank = Boolean(input.bank?.accountNumber?.trim() || input.bank?.ifsc?.trim())
  const hasVpa = Boolean(input.vpa?.trim())
  if (hasBank === hasVpa) {
    throw new PayoutOnboardingError('INVALID_PAYOUT_ACCOUNT', 'Provide exactly one of bank account or UPI VPA.')
  }
  if (hasBank) {
    const accountNumber = (input.bank?.accountNumber || '').trim()
    const ifsc = (input.bank?.ifsc || '').trim().toUpperCase()
    if (!ACCOUNT_NUMBER_RE.test(accountNumber)) {
      throw new PayoutOnboardingError('INVALID_ACCOUNT_NUMBER', 'Bank account number must be 5-35 letters/digits.')
    }
    if (!IFSC_RE.test(ifsc)) {
      throw new PayoutOnboardingError('INVALID_IFSC', 'IFSC must be 11 characters like HDFC0000053.')
    }
    return {
      accountHolderName: name,
      accountType: 'BANK',
      masked: `****${accountNumber.slice(-4)}`,
      ifsc,
      bank: { accountNumber, ifsc },
      vpa: null,
    }
  }
  const vpa = (input.vpa || '').trim()
  if (!VPA_RE.test(vpa)) {
    throw new PayoutOnboardingError('INVALID_VPA', 'UPI id must look like name@bank.')
  }
  const [local, domain] = vpa.split('@')
  return {
    accountHolderName: name,
    accountType: 'VPA',
    masked: `${local.slice(0, 2)}***@${domain}`,
    ifsc: null,
    bank: null,
    vpa,
  }
}

function delegateFor(db: any, partnerType: PayoutPartnerType): any {
  if (partnerType === 'PHARMACY') return db.pharmacy
  if (partnerType === 'DOCTOR') return db.doctor
  return db.lab
}

export interface PayoutOnboardingStatus {
  partnerType: PayoutPartnerType
  partnerId: string
  status: string
  accountType: string | null
  accountMasked: string | null
  ifsc: string | null
  hasFundAccount: boolean
  onboardedAt: Date | string | null
  /** Admin userId who onboarded/replaced the destination (maker). */
  onboardedBy: string | null
}

function toStatus(partnerType: PayoutPartnerType, row: any): PayoutOnboardingStatus {
  return {
    partnerType,
    partnerId: row.id,
    status: row.payoutOnboardingStatus ?? (row.razorpayxFundAccountId ? 'ONBOARDED' : 'NOT_STARTED'),
    accountType: row.payoutAccountType ?? null,
    accountMasked: row.payoutAccountMasked ?? null,
    ifsc: row.payoutIfsc ?? null,
    hasFundAccount: Boolean(row.razorpayxFundAccountId),
    onboardedAt: row.payoutOnboardedAt ?? null,
    onboardedBy: row.payoutOnboardedBy ?? null,
  }
}

export async function getPayoutOnboardingStatus(
  db: any,
  partnerType: PayoutPartnerType,
  partnerId: string,
): Promise<PayoutOnboardingStatus | null> {
  const row = await delegateFor(db, partnerType).findUnique({ where: { id: partnerId } })
  return row ? toStatus(partnerType, row) : null
}

/** Cooling-off window (hours) after onboarding/replacing a destination. */
export function payoutOnboardingCoolingOffHours(): number {
  const raw = process.env.PAYOUT_ONBOARDING_COOLING_OFF_HOURS?.trim()
  if (!raw) return 24
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 && n <= 24 * 30 ? n : 24
}

export type OnboardingMakerCheckerVerdict =
  | { ok: true }
  | { ok: false; code: 'ONBOARDING_MAKER_CHECKER'; message: string; retryAfterSec: number }

/**
 * Maker-checker for money destinations: the admin who onboarded or
 * replaced the payout account may not approve a payout to it during
 * the cooling-off window. A different approver is always allowed;
 * the maker is allowed again once the window passes (no permanent
 * single-admin deadlock). Partners onboarded before onboardedBy was
 * recorded (null) have no maker to check against.
 */
export function payoutOnboardingCoolingOffVerdict(input: {
  actorId: string
  onboardedBy?: string | null
  onboardedAt?: Date | string | null
  now?: Date
  coolingOffHours?: number
}): OnboardingMakerCheckerVerdict {
  if (!input.onboardedBy || input.onboardedBy !== input.actorId) return { ok: true }
  const hours = input.coolingOffHours ?? payoutOnboardingCoolingOffHours()
  if (hours <= 0) return { ok: true }
  const onboardedMs = input.onboardedAt ? new Date(input.onboardedAt).getTime() : NaN
  if (!Number.isFinite(onboardedMs)) {
    // Maker recorded but no timestamp: treat as just-onboarded.
    return {
      ok: false,
      code: 'ONBOARDING_MAKER_CHECKER',
      message:
        'Maker-checker: you onboarded/replaced this payout account, so a different admin must approve the first payout to it (or retry after the cooling-off window).',
      retryAfterSec: Math.ceil(hours * 3600),
    }
  }
  const nowMs = (input.now ?? new Date()).getTime()
  const retryAfterSec = Math.ceil((onboardedMs + hours * 3600_000 - nowMs) / 1000)
  if (retryAfterSec <= 0) return { ok: true }
  return {
    ok: false,
    code: 'ONBOARDING_MAKER_CHECKER',
    message:
      'Maker-checker: you onboarded/replaced this payout account recently, so a different admin must approve this payout (or retry after the cooling-off window).',
    retryAfterSec,
  }
}

export interface OnboardDeps {
  createContact?: typeof createRazorpayXContact
  createFundAccount?: typeof createRazorpayXFundAccount
}

/**
 * Onboard (or, with replace=true, re-point) a partner's payout account.
 * Idempotent: an already-ONBOARDED partner without replace returns the
 * existing status and makes NO provider call.
 */
export async function onboardPayoutAccount(
  db: any,
  input: {
    partnerType: PayoutPartnerType
    partnerId: string
    account: PayoutAccountInput
    replace?: boolean
    /** Admin performing the onboarding (stored as payoutOnboardedBy). */
    actorId?: string | null
  },
  deps: OnboardDeps = {},
): Promise<{ status: PayoutOnboardingStatus; created: boolean }> {
  const validated = validatePayoutAccount(input.account)
  const delegate = delegateFor(db, input.partnerType)
  const row = await delegate.findUnique({ where: { id: input.partnerId } })
  if (!row) {
    throw new PayoutOnboardingError('PARTNER_NOT_FOUND', `${input.partnerType.toLowerCase()} not found`)
  }
  if (row.verificationStatus !== 'APPROVED') {
    throw new PayoutOnboardingError(
      'PARTNER_NOT_APPROVED',
      'Only an APPROVED partner can be onboarded for payouts. Verify the partner first.',
    )
  }
  if (row.razorpayxFundAccountId && !input.replace) {
    return { status: toStatus(input.partnerType, row), created: false }
  }

  const createContact = deps.createContact ?? createRazorpayXContact
  const createFundAccount = deps.createFundAccount ?? createRazorpayXFundAccount

  let contactId: string | null = row.razorpayxContactId ?? null
  try {
    if (!contactId) {
      const contact = await createContact({
        name: validated.accountHolderName,
        email: input.account.email ?? row.email ?? null,
        phone: input.account.phone ?? null,
        referenceId: `${input.partnerType.toLowerCase()}:${input.partnerId}`,
      })
      contactId = contact.id
      // Persist the contact immediately: if fund-account creation then
      // fails, the retry reuses this contact instead of minting another.
      await delegate.update({
        where: { id: input.partnerId },
        data: { razorpayxContactId: contactId, payoutOnboardingStatus: 'CONTACT_CREATED' },
      })
    }
    const fund = await createFundAccount(
      validated.bank
        ? {
            contactId,
            accountType: 'bank_account',
            accountHolderName: validated.accountHolderName,
            ifsc: validated.bank.ifsc,
            accountNumber: validated.bank.accountNumber,
          }
        : { contactId, accountType: 'vpa', vpaAddress: validated.vpa as string },
    )
    const updated = await delegate.update({
      where: { id: input.partnerId },
      data: {
        razorpayxContactId: contactId,
        razorpayxFundAccountId: fund.id,
        payoutAccountType: validated.accountType,
        payoutAccountMasked: validated.masked,
        payoutIfsc: validated.ifsc,
        payoutOnboardingStatus: 'ONBOARDED',
        payoutOnboardedAt: new Date(),
        payoutOnboardedBy: input.actorId ?? null,
      },
    })
    return { status: toStatus(input.partnerType, updated), created: true }
  } catch (err) {
    if (err instanceof PayoutNotConfigured) throw err // row untouched, honest 503 upstream
    // Mark FAILED only when we are not clobbering a working account
    // (a failed replace keeps the old fund account live).
    if (!row.razorpayxFundAccountId) {
      await delegate
        .update({
          where: { id: input.partnerId },
          data: { payoutOnboardingStatus: 'FAILED' },
        })
        .catch(() => undefined)
    }
    throw new PayoutOnboardingError(
      'PAYOUT_ONBOARDING_FAILED',
      'RazorpayX could not create the payout account. Check the bank details and retry.',
    )
  }
}
