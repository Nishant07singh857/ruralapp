import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { generateToken } from '@/lib/auth'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, shortTextSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postHandlerBodySchema = z.object({
  code: shortTextSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/referrals — returns the current user's referral code + summary stats
// Generates a code on the fly if the user doesn't have one yet.
async function getHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER', 'PHARMACY_ADMIN', 'DOCTOR', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  // Find or create this user's own referral record
  let referral = await db.referral.findFirst({ where: { referrerId: session.userId, referredUserId: null } })
  if (!referral) {
    // Unpredictable crypto-random code (generateToken uses crypto.randomInt);
    // never derived from the user id. Retry on collision.
    let attempts = 0
    let code = generateToken(12)
    while (attempts < 5) {
      const exists = await db.referral.findUnique({ where: { code } })
      if (!exists) break
      code = generateToken(12)
      attempts += 1
    }
    referral = await db.referral.create({
      data: { code, referrerId: session.userId, status: 'PENDING', rewardAmount: 5000n }, // paise (Rs50)
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'REFERRAL_CODE_CREATED',
        resourceType: 'Referral',
        resourceId: referral.id,
        metadata: JSON.stringify({ code }),
      },
    })
  }

  // Find all referrals made via this user's code (i.e. rows where they are the
  // referrer AND a referred user is recorded — i.e. the row was created when
  // another user applied this referrer's code at registration).
  const referrals = await db.referral.findMany({
    where: { referrerId: session.userId, referredUserId: { not: null } },
    orderBy: { createdAt: 'desc' },
  })

  const stats = {
    total: referrals.length,
    registered: referrals.filter((r) => ['REGISTERED', 'ELIGIBLE', 'REWARDED'].includes(r.status)).length,
    eligible: referrals.filter((r) => ['ELIGIBLE', 'REWARDED'].includes(r.status)).length,
    rewarded: referrals.filter((r) => r.status === 'REWARDED').length,
    // Paise (BigInt-safe sum, serialised as number).
    totalEarnedPaise: Number(
      referrals
        .filter((r: any) => r.status === 'REWARDED')
        .reduce((sum: bigint, r: any) => sum + r.rewardAmount, 0n),
    ),
  }

  return ok({
    code: referral.code,
    referralId: referral.id,
    stats,
    referrals: referrals.map((r) => ({
      id: r.id,
      status: r.status,
      rewardAmount: r.rewardAmount,
      createdAt: r.createdAt,
      completedAt: r.completedAt,
      referredUserId: r.referredUserId,
      // Don't leak email/phone of referred users for privacy; show masked
      referredEmail: r.referredEmail ? maskEmail(r.referredEmail) : null,
      referredPhone: r.referredPhone ? maskPhone(r.referredPhone) : null,
    })),
  })
}

// POST /api/v1/referrals — current user enters a referral code (e.g. during onboarding)
// Body: { code }
// Records that this user was referred by the holder of `code`. Reward triggers
// happen later when the referred user's first order is DELIVERED (see
// orders/[id]/status route).
async function postHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const code = (body.code || '').toString().trim().toUpperCase()
  if (!code) return badRequest('Referral code is required')

  // Only the owner's own code row (referredUserId null) is redeemable;
  // per-referred-user rows are records, not codes. Reward therefore always
  // credits the code owner (referrerId below), never a client-supplied id.
  const referrerReferral = await db.referral.findFirst({
    where: { code, referredUserId: null },
  })
  if (!referrerReferral) return badRequest('Invalid referral code')
  if (referrerReferral.referrerId === session.userId) return badRequest('You cannot refer yourself')

  // Check whether this user already has a referrer on record (a separate row
  // where they are the referred user).
  const existing = await db.referral.findFirst({ where: { referredUserId: session.userId } })
  if (existing) return badRequest('You have already applied a referral code')

  // Create a NEW Referral row where the referrer is the original code holder
  // and the referred user is the current user. Status starts as REGISTERED.
  // Moves to ELIGIBLE+REWARDED when their first order is DELIVERED.
  let recordCode = generateToken(12)
  for (let i = 0; i < 5; i++) {
    if (!(await db.referral.findUnique({ where: { code: recordCode } }))) break
    recordCode = generateToken(12)
  }
  const record = await db.referral.create({
    data: {
      // Random internal code for the per-referred-user row — never derived
      // from the user id and never redeemable (see lookup above).
      code: recordCode,
      referrerId: referrerReferral.referrerId,
      referredUserId: session.userId,
      referredEmail: session.email,
      status: 'REGISTERED',
      rewardType: 'WALLET_CREDIT',
      rewardAmount: 5000n, // paise (Rs50)
    },
  })

  // Auto-create a personal first-order coupon for the referred user (₹25 off).
  // Code is crypto-random (never REFERRAL-{userId-suffix}: predictable codes
  // let anyone steal the coupon) and owner-bound via the description marker
  // checked in coupons/validate + coupons/redeem. perUserLimit=1,
  // usageLimit=1, category=REFERRAL (excluded from the public coupon list).
  let couponCode = ''
  for (let i = 0; i < 5 && !couponCode; i++) {
    const candidate = `REFERRAL-${generateToken(12)}`
    if (await db.coupon.findUnique({ where: { code: candidate } })) continue
    await db.coupon.create({
      data: {
        code: candidate,
        description: `₹25 off first order (referral reward) [owner:${session.userId}]`,
        type: 'FLAT',
        value: 2500n, // paise (Rs25 FLAT)
        minOrder: 0n,
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
        usageLimit: 1,
        perUserLimit: 1,
        active: true,
        category: 'REFERRAL',
      },
    })
    couponCode = candidate
  }
  if (!couponCode) return badRequest('Could not create referral coupon; please retry')

  // Notify the referrer
  await db.notification.create({
    data: {
      userId: referrerReferral.referrerId,
      type: 'REFERRAL_REGISTERED',
      title: 'New Referral Registered!',
      message: `${session.name} just registered using your referral code. You'll earn ₹50 when they complete their first order.`,
      data: JSON.stringify({ referralId: record.id, code }),
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REFERRAL_APPLIED',
      resourceType: 'Referral',
      resourceId: record.id,
      metadata: JSON.stringify({ referrerId: referrerReferral.referrerId, code, couponCode }),
    },
  })

  return ok({ referral: record, couponCode })
}

function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!domain) return '***'
  return `${name.slice(0, 2)}***@${domain}`
}

function maskPhone(phone: string): string {
  if (phone.length < 4) return '***'
  return `******${phone.slice(-4)}`
}

export const GET = withObservability({ name: 'referrals.get' }, getHandler)
export const POST = withObservability({ name: 'referrals.apply' }, postHandler)
