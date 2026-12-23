import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema } from '@/lib/validation'
import {
  getPayoutOnboardingStatus,
  onboardPayoutAccount,
  PayoutOnboardingError,
} from '@/lib/payout-onboarding'
import { PayoutNotConfigured } from '@/lib/payments/razorpayx'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const partnerTypeSchema = z.enum(['PHARMACY', 'DOCTOR', 'LAB'])

const getQuerySchema = z.object({
  partnerType: partnerTypeSchema,
  partnerId: idSchema,
})

const postBodySchema = z.object({
  partnerType: partnerTypeSchema,
  partnerId: idSchema,
  accountHolderName: z.string().trim().min(3).max(120),
  bank: z
    .object({
      accountNumber: z.string().trim().min(5).max(35),
      ifsc: z.string().trim().length(11),
    })
    .nullable()
    .optional(),
  vpa: z.string().trim().max(128).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  // Replacing a live payout account: sensitive, needs typed confirm.
  replace: z.boolean().optional(),
  confirmText: z.string().max(64).optional(),
  reason: z.string().trim().max(500).optional(),
})

// GET /api/v1/admin/payout-onboarding?partnerType=&partnerId=
// Onboarding state only — masked account, never full bank details.
async function GETHandler(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const status = await getPayoutOnboardingStatus(
    db as any,
    parsed.data.partnerType,
    parsed.data.partnerId,
  )
  if (!status) return fail({ code: 'PARTNER_NOT_FOUND', message: 'Partner not found' }, 404)
  return ok(status)
}

// POST /api/v1/admin/payout-onboarding — create RazorpayX contact +
// fund account for a pharmacy/doctor/lab and store the ids (audit
// C-H05). MFA step-up required; replacing an onboarded account also
// needs confirmText "REPLACE PAYOUT ACCOUNT" + a reason. Bank details
// are sent to RazorpayX only — the audit log records partner, masked
// account and actor, never the account number/VPA. Only APPROVED
// partners can be onboarded. Audit is FAIL-CLOSED for this money-
// destination change: the intent audit row is written BEFORE the
// destination moves, and if that write fails nothing is onboarded.
// The actor is stored as payoutOnboardedBy for maker-checker
// cooling-off at settlement approve.
async function POSTHandler(req: NextRequest) {
  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'onboarding a payout account')
  if (mfaGate) return mfaGate

  const { partnerType, partnerId, replace } = parsed.data
  if (replace) {
    if (parsed.data.confirmText !== 'REPLACE PAYOUT ACCOUNT' || !parsed.data.reason) {
      return fail(
        {
          code: 'CONFIRM_REQUIRED',
          message: 'Replacing a payout account needs confirmText "REPLACE PAYOUT ACCOUNT" and a reason.',
        },
        400,
      )
    }
  }

  // Fail-closed audit intent: no audit row, no destination change.
  try {
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: replace ? 'PAYOUT_ACCOUNT_REPLACE_INTENT' : 'PAYOUT_ACCOUNT_ONBOARD_INTENT',
        resourceType: partnerType,
        resourceId: partnerId,
        metadata: JSON.stringify({
          replace: Boolean(replace),
          reason: parsed.data.reason ?? null,
        }),
      },
    })
  } catch {
    return fail(
      {
        code: 'AUDIT_UNAVAILABLE',
        message: 'Audit log is unavailable; the payout account was NOT changed. Please retry.',
      },
      503,
    )
  }

  try {
    const { status, created } = await onboardPayoutAccount(db as any, {
      partnerType,
      partnerId,
      replace: Boolean(replace),
      actorId: session.userId,
      account: {
        accountHolderName: parsed.data.accountHolderName,
        bank: parsed.data.bank ?? null,
        vpa: parsed.data.vpa ?? null,
        email: parsed.data.email ?? null,
        phone: parsed.data.phone ?? null,
      },
    })
    // Result audit: the intent row above already proves who moved the
    // destination, so a failure here is logged via the error envelope
    // path only if it throws — keep it awaited (not swallowed) so an
    // audit outage is visible, while the idempotent replay above
    // makes a client retry safe.
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: replace ? 'PAYOUT_ACCOUNT_REPLACED' : 'PAYOUT_ACCOUNT_ONBOARDED',
        resourceType: partnerType,
        resourceId: partnerId,
        metadata: JSON.stringify({
          created,
          accountType: status.accountType,
          accountMasked: status.accountMasked,
          ifsc: status.ifsc,
          reason: parsed.data.reason ?? null,
        }),
      },
    })
    return ok({ ...status, created, idempotentReplay: !created })
  } catch (err) {
    if (err instanceof PayoutNotConfigured) {
      return fail(
        {
          code: 'PAYOUT_NOT_CONFIGURED',
          message: 'RazorpayX is not configured on this server; payout onboarding is unavailable.',
        },
        503,
      )
    }
    if (err instanceof PayoutOnboardingError) {
      const httpStatus =
        err.code === 'PARTNER_NOT_FOUND'
          ? 404
          : err.code === 'PARTNER_NOT_APPROVED'
            ? 403
            : err.code === 'PAYOUT_ONBOARDING_FAILED'
              ? 502
              : 400
      return fail({ code: err.code, message: err.message }, httpStatus)
    }
    throw err
  }
}

export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
