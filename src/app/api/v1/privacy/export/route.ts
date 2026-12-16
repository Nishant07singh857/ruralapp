import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { badRequest, unauthorized, requireSession } from '@/lib/api'
import { rateLimit } from '@/lib/rate-limit'
import { withObservability } from '@/lib/with-observability'
import { fetchAllPages, serializeExportJson } from '@/lib/data-rights'

export const runtime = 'nodejs'

// GET /api/v1/privacy/export — DPDP right of access: the patient downloads
// their own data as JSON. Auth + ownership only, per-user rate-limited,
// audit-logged. COMPLETE export (report §9 item 14): every category is
// paged to exhaustion (no silent 1000-row cap), payments/support/wallet
// included, BigInt paise serialised as strings. Secrets are never
// included: password/OTP/token hashes, MFA secret, FCM tokens, delivery
// OTPs, payment signatures, encrypted policy/ABHA numbers, private
// storage keys.
async function exportHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')
  const patientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
  if (!patientId) return badRequest('Patient account required')

  if (!rateLimit(`dpdp-export:${session.userId}`, 3, 3600)) {
    return NextResponse.json(
      { success: false, error: { code: 'RATE_LIMITED', message: 'Export limit reached (3/hour). Try later.' } },
      { status: 429 },
    )
  }

  const userId = session.userId
  const page = <T,>(fn: (skip: number, take: number) => Promise<T[]>) => fetchAllPages(fn, 500)

  const [
    user, patient, orders, payments, paymentTransactions, prescriptions,
    labOrders, appointments, consents, reviews, familyMembers, refills,
    medicineRequests, medicineSearchRequests, carePlans, supportTickets,
    wallet, walletTransactions, subscriptions, addresses, notifications,
    couponRedemptions, referrals, insurancePolicies, insurancePreAuths,
    insuranceClaims, abdmConsentArtefacts, dataRightsRequests, grievances,
  ] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, phone: true, role: true, preferredLanguage: true, isVerified: true, createdAt: true },
    }),
    db.patient.findUnique({
      where: { id: patientId },
      select: {
        id: true, dob: true, gender: true, address: true, pincode: true, city: true,
        state: true, latitude: true, longitude: true, emergencyContact: true,
        abhaNumberLast4: true, abhaAddress: true, abhaLinkedAt: true,
        abhaVerificationStatus: true,
      },
    }),
    page((skip, take) => db.order.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      include: {
        items: true,
        statusHistory: true,
        delivery: {
          select: {
            id: true, status: true, etaMinutes: true, assignedAt: true,
            acceptedAt: true, pickedUpAt: true, deliveredAt: true, distanceKm: true,
          },
        },
      },
    })),
    page((skip, take) => db.payment.findMany({
      where: { order: { patientId } }, orderBy: { id: 'asc' }, skip, take,
      select: {
        id: true, orderId: true, amount: true, method: true, status: true,
        transactionId: true, gatewayRef: true, razorpayOrderId: true,
        razorpayPaymentId: true, currency: true, createdAt: true, updatedAt: true,
      },
    })),
    page((skip, take) => db.paymentTransaction.findMany({
      where: { payment: { order: { patientId } } }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.prescription.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      include: {
        items: true,
        prescriptionDocuments: {
          select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true },
        },
      },
    })),
    page((skip, take) => db.labOrder.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      select: {
        id: true, orderCode: true, labId: true, testId: true, status: true,
        scheduledAt: true, homeCollection: true, address: true, pincode: true,
        price: true, paymentStatus: true, sampleCollectedAt: true,
        reportReadyAt: true, deliveredAt: true, cancelledAt: true,
        cancelReason: true, createdAt: true, updatedAt: true,
      },
    })),
    page((skip, take) => db.appointment.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.consent.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.review.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.familyMember.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.refillSchedule.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.medicineRequest.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      include: { responses: true },
    })),
    page((skip, take) => db.medicineSearchRequest.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      include: { items: true },
    })),
    page((skip, take) => db.carePlan.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      include: { items: { include: { completions: true } } },
    })),
    page((skip, take) => db.supportTicket.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
      include: { messages: true },
    })),
    db.wallet.findUnique({ where: { userId } }),
    page((skip, take) => db.walletTransaction.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.subscription.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
      select: {
        id: true, plan: true, status: true, startedAt: true, expiresAt: true,
        cancelAtPeriodEnd: true, cancelledAt: true, lastPaymentAt: true,
        amount: true, paymentCycle: true, autoRenew: true, createdAt: true,
      },
    })),
    page((skip, take) => db.userAddress.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
      include: { address: true },
    })),
    page((skip, take) => db.notification.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.couponRedemption.findMany({
      where: { userId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.referral.findMany({
      where: { OR: [{ referrerId: userId }, { referredUserId: userId }] },
      orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.insurancePolicy.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      select: {
        id: true, insurerCode: true, insurerName: true, tpaCode: true,
        policyNumberLast4: true, planName: true, policyType: true,
        sumInsuredPaise: true, validFrom: true, validTo: true, status: true,
        verificationStatus: true, eligibilityStatus: true, createdAt: true,
      },
    })),
    page((skip, take) => db.insurancePreAuth.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.insuranceClaim.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.abdmConsentArtefact.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
      include: { events: true },
    })),
    page((skip, take) => db.dataRightsRequest.findMany({
      where: { patientId }, orderBy: { id: 'asc' }, skip, take,
    })),
    page((skip, take) => db.grievance.findMany({
      where: { OR: [{ userId }, { patientId }] }, orderBy: { id: 'asc' }, skip, take,
    })),
  ])

  const consentEvents = consents.length
    ? await fetchAllPages((skip, take) => db.consentEvent.findMany({
        where: { consentId: { in: consents.map((c) => c.id) } },
        orderBy: { id: 'asc' }, skip, take,
      }), 500)
    : []

  const categories = {
    orders, payments, paymentTransactions, prescriptions, labOrders,
    appointments, consents, consentEvents, reviews, familyMembers, refills,
    medicineRequests, medicineSearchRequests, carePlans, supportTickets,
    walletTransactions, subscriptions, addresses, notifications,
    couponRedemptions, referrals, insurancePolicies, insurancePreAuths,
    insuranceClaims, abdmConsentArtefacts, dataRightsRequests, grievances,
  }
  const counts = Object.fromEntries(
    Object.entries(categories).map(([key, rows]) => [key, rows.length]),
  )

  await db.auditLog.create({
    data: {
      actorId: userId, actorRole: session.role, action: 'DPDP_DATA_EXPORT',
      resourceType: 'Patient', resourceId: patientId,
      metadata: JSON.stringify({ counts }),
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  })

  const payload = {
    exportedAt: new Date().toISOString(),
    format: 'swasth-dpdp-export-v2',
    complete: true,
    counts,
    profile: user, patient, wallet,
    ...categories,
    note: 'Money amounts are paise, serialised as strings. This export is complete (paged to exhaustion, no row cap). Secrets (password/OTP/token/MFA/FCM, delivery OTP, payment signature, encrypted identifiers, storage keys) are excluded. Records retained under law (orders/invoices/audit) are included here and are not deleted on erasure.',
  }
  return new NextResponse(serializeExportJson(payload), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="swasth-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  })
}

export const GET = withObservability({ name: 'privacy.export' }, exportHandler)
