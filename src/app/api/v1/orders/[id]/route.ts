import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, unauthorized, getSession } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/orders/[id] — authenticated + ownership-scoped (404 for non-owners).
// Patient: own orders. Pharmacy: orders placed with them. Delivery partner:
// assigned (Delivery.partnerId) only. Admin/super: all.
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession(req)
    if (!session) return unauthorized('Authentication required')
    const parsedParams = parseParams(await params, getParamsSchema)
    if (!parsedParams.ok) return parsedParams.response
    const { id } = parsedParams.data
    const order = await db.order.findUnique({
      where: { id },
      include: {
        items: { include: { medicine: true } },
        patient: { include: { user: { select: safeUserSelect } } },
        pharmacy: {
          select: {
            id: true, name: true, ownerName: true, address: true, pincode: true,
            city: true, state: true, latitude: true, longitude: true,
            operatingHours: true, rating: true, verificationStatus: true,
          },
        },
        payment: { select: { id: true, amount: true, method: true, status: true, createdAt: true, updatedAt: true } },
        // delivery.otp deliberately excluded — it is a handover secret.
        delivery: { select: { id: true, partnerId: true, partnerName: true, partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    })
    if (!order) return notFound('Order not found')

    let allowed = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
    if (!allowed && session.role === 'PATIENT') {
      const patientId = session.patientId
        || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
      allowed = !!patientId && order.patientId === patientId
    }
    if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
      const pharmacyId = session.pharmacyId
        || (await db.pharmacy.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
      allowed = !!pharmacyId && order.pharmacyId === pharmacyId
    }
    if (!allowed && session.role === 'DELIVERY_PARTNER') {
      allowed = (order.delivery as any)?.partnerId === session.userId
    }
    if (!allowed) return notFound('Order not found')

    // The delivery OTP is the patient's handover secret: reveal it
    // ONLY to the owning patient (they read it to the partner), and
    // only while the delivery is still in flight. Partner/pharmacy/
    // admin responses never carry it.
    const isOwningPatient =
      session.role === 'PATIENT' &&
      !!order.delivery &&
      !['DELIVERED', 'FAILED', 'CANCELLED'].includes(order.delivery.status) &&
      !['DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED', 'REFUNDED', 'EXPIRED'].includes(order.status)
    let deliveryOtp: string | null = null
    let hasProofPhoto = false
    if (order.delivery) {
      try {
        const extra = await dbx.delivery.findUnique({
          where: { orderId: id },
          select: { otp: true, proofPhotoPath: true },
        })
        if (isOwningPatient) deliveryOtp = extra?.otp ?? null
        hasProofPhoto = !!extra?.proofPhotoPath
      } catch (err) {
        if (!isSchemaPendingError(err)) throw err
        if (isOwningPatient) {
          const legacy = await db.delivery.findUnique({
            where: { orderId: id },
            select: { otp: true },
          })
          deliveryOtp = legacy?.otp ?? null
        }
      }
    }
    return ok({
      order: {
        ...order,
        delivery: order.delivery
          ? { ...order.delivery, otp: deliveryOtp, hasProofPhoto }
          : null,
      },
    })
  } catch (error) {
    log.error({ msg: 'orders/[id] error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
