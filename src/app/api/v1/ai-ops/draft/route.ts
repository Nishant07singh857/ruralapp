import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, unauthorized, requireSession } from '@/lib/api'
import { parseBody, idSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { ocrOutputSchema } from '@/lib/ai-guard'
import {
  AI_OPS_KINDS, roleAllowedForKind, assertNoAutoExecute, type AiOpsDraft, type AiOpsKind,
  draftOfferReply, stockExpiryAlerts, rxOcrAssistDraft,
  visitSummaryDraft, rxDraft, labReportSummaryDraft, criticalValueAlertDraft,
  routeBatchingSuggestion, etaMessageDraft, supportAnswer,
  fraudSignals, licenceExpirySignals, settlementAnomalies, demandForecastSurfacing,
  refillAdherenceDraft, priceGenericDraft,
} from '@/lib/ai-ops'
import { aiOpsGate, writeDraftAudit, type AiOpsDb } from '@/lib/ai-ops/server'

export const runtime = 'nodejs'

const bodySchema = z.object({
  kind: z.enum(AI_OPS_KINDS),
  language: z.enum(['en', 'hi', 'mr', 'bn', 'ta']).optional(),
  vendorRequested: z.boolean().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
})

const str = z.string().trim().max(4000).nullable().optional()
const labValueSchema = z.object({
  name: z.string().trim().min(1).max(200),
  value: z.union([z.number(), z.string().max(50)]),
  unit: str, refLow: z.number().nullable().optional(), refHigh: z.number().nullable().optional(),
  criticalLow: z.number().nullable().optional(), criticalHigh: z.number().nullable().optional(), flag: str,
})

function payloadError(message: string) {
  return badRequest(message, 'AI_OPS_PAYLOAD_INVALID')
}

async function buildDraft(kind: AiOpsKind, p: Record<string, unknown>, language: string | undefined, session: NonNullable<Awaited<ReturnType<typeof requireSession>>>): Promise<AiOpsDraft | NextResponse> {
  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  switch (kind) {
    case 'pharmacy.offer-reply': {
      const schema = z.object({
        requestId: idSchema.optional(), medicineName: z.string().trim().min(1).max(200).optional(),
        quantity: z.number().int().min(1).max(10000).optional(), prescriptionId: idSchema.nullable().optional(),
        deliveryTime: str, pickupTime: str,
      })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('Invalid offer-reply payload')
      let medicineName = parsed.data.medicineName
      let quantity = parsed.data.quantity ?? 1
      let prescriptionId = parsed.data.prescriptionId ?? null
      if (parsed.data.requestId) {
        const req = await db.medicineRequest.findUnique({ where: { id: parsed.data.requestId } })
        if (!req) return payloadError('Medicine request not found')
        medicineName = req.medicineName; quantity = req.quantity; prescriptionId = req.prescriptionId
      }
      if (!medicineName) return payloadError('medicineName or requestId required')
      const pharmacyId = session.pharmacyId
      const inventory = pharmacyId
        ? await db.inventory.findFirst({ where: { pharmacyId, medicine: { name: { equals: medicineName, mode: 'insensitive' } } } })
        : null
      const pharmacy = pharmacyId ? await db.pharmacy.findUnique({ where: { id: pharmacyId }, select: { name: true } }) : null
      return draftOfferReply({
        request: { id: parsed.data.requestId, medicineName, quantity, prescriptionId },
        inventory: inventory ? { quantity: inventory.quantity, sellingPricePaise: inventory.sellingPrice, expiryDate: inventory.expiryDate, availabilityStatus: inventory.availabilityStatus } : null,
        pharmacyName: pharmacy?.name ?? null,
        deliveryTime: parsed.data.deliveryTime ?? null, pickupTime: parsed.data.pickupTime ?? null,
      })
    }
    case 'pharmacy.stock-expiry-alerts':
    case 'admin.demand-forecast': {
      const pharmacyId = (typeof p.pharmacyId === 'string' && isAdmin ? p.pharmacyId : session.pharmacyId) || null
      if (!pharmacyId) return payloadError('No pharmacy linked to your account')
      if (!isAdmin && session.pharmacyId !== pharmacyId) return forbidden('Own pharmacy only')
      const inventory = await db.inventory.findMany({
        where: { pharmacyId }, include: { medicine: { select: { name: true } } }, take: 500,
      })
      const since = new Date(Date.now() - 30 * 86400000)
      const items = await db.orderItem.findMany({
        where: { order: { pharmacyId, createdAt: { gte: since } } },
        select: { medicineId: true, medicineName: true, quantity: true }, take: 5000,
      })
      const sold = new Map<string, number>()
      for (const i of items) sold.set(i.medicineId ?? i.medicineName, (sold.get(i.medicineId ?? i.medicineName) ?? 0) + i.quantity)
      if (kind === 'admin.demand-forecast') {
        return demandForecastSurfacing(inventory.map((i) => ({
          medicineName: i.medicine?.name ?? 'Unknown', currentStock: i.quantity,
          sold30d: sold.get(i.medicineId) ?? sold.get(i.medicine?.name ?? '') ?? 0,
        })))
      }
      return stockExpiryAlerts(inventory.map((i) => ({
        medicineId: i.medicineId, medicineName: i.medicine?.name ?? 'Unknown', quantity: i.quantity,
        expiryDate: i.expiryDate, batchNumber: i.batchNumber,
        sold30d: sold.get(i.medicineId) ?? sold.get(i.medicine?.name ?? '') ?? null,
      })))
    }
    case 'pharmacy.rx-ocr-assist': {
      const parsed = ocrOutputSchema.safeParse(p.ocr ?? p)
      if (!parsed.success) return payloadError('Valid OCR output required (run prescription-ocr first)')
      return rxOcrAssistDraft(parsed.data, { prescriptionId: typeof p.prescriptionId === 'string' ? p.prescriptionId : undefined })
    }
    case 'doctor.visit-summary': {
      const schema = z.object({ appointmentId: idSchema.optional(), reason: str, doctorNotes: str, diagnosis: str, advice: str, followUp: str, vitals: z.record(z.string(), z.union([z.string(), z.number()])).nullable().optional() })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('Invalid visit-summary payload')
      return visitSummaryDraft(parsed.data)
    }
    case 'doctor.rx-draft': {
      const schema = z.object({
        appointmentId: idSchema.optional(), diagnosis: str,
        items: z.array(z.object({
          medicineName: z.string().trim().min(1).max(200), strength: str, dosage: str,
          frequency: str, duration: str, quantity: z.number().int().min(0).max(10000).nullable().optional(), instructions: str,
        })).max(50).optional(),
      })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('Invalid rx-draft payload')
      return rxDraft(parsed.data)
    }
    case 'lab.report-summary':
    case 'lab.critical-value-alert': {
      const schema = z.object({
        labOrderId: idSchema.optional(), testName: z.string().trim().min(1).max(200).optional(),
        values: z.array(labValueSchema).max(100),
      })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('testName and lab-supplied values[] required — values are never invented')
      let testName = parsed.data.testName
      if (parsed.data.labOrderId) {
        const order = await db.labOrder.findUnique({ where: { id: parsed.data.labOrderId }, include: { test: { select: { name: true } } } })
        if (!order) return payloadError('Lab order not found')
        if (!isAdmin && session.labId && order.labId !== session.labId) return forbidden('Own lab only')
        testName = testName ?? order.test.name
      }
      if (!testName) return payloadError('testName or labOrderId required')
      const input = { labOrderId: parsed.data.labOrderId, testName, values: parsed.data.values, language }
      return kind === 'lab.report-summary' ? labReportSummaryDraft(input) : criticalValueAlertDraft(input)
    }
    case 'delivery.route-batching': {
      const deliveries = await db.delivery.findMany({
        where: isAdmin ? { status: { in: ['ASSIGNED', 'ACCEPTED', 'AT_PHARMACY', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED'] } } : { partnerId: session.userId, status: { in: ['ASSIGNED', 'ACCEPTED', 'AT_PHARMACY', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED'] } },
        include: { order: { select: { orderCode: true, deliveryPincode: true } } }, take: 50,
      })
      return routeBatchingSuggestion(deliveries.map((d) => ({
        deliveryId: d.id, orderCode: d.order.orderCode, pincode: d.order.deliveryPincode,
        status: d.status, etaMinutes: d.etaMinutes,
      })))
    }
    case 'delivery.eta-message': {
      const schema = z.object({ deliveryId: idSchema.optional(), orderCode: str, etaMinutes: z.number().int().min(0).max(1440).nullable().optional(), distanceKm: z.number().min(0).max(500).nullable().optional() })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('Invalid eta-message payload')
      let { orderCode, etaMinutes } = parsed.data
      if (parsed.data.deliveryId) {
        const d = await db.delivery.findUnique({ where: { id: parsed.data.deliveryId }, include: { order: { select: { orderCode: true } } } })
        if (!d) return payloadError('Delivery not found')
        if (!isAdmin && d.partnerId !== session.userId) return forbidden('Own deliveries only')
        orderCode = orderCode ?? d.order.orderCode; etaMinutes = etaMinutes ?? d.etaMinutes
      }
      return etaMessageDraft({ deliveryId: parsed.data.deliveryId, orderCode, etaMinutes, distanceKm: parsed.data.distanceKm, language })
    }
    case 'support.answer': {
      const schema = z.object({ question: z.string().trim().min(1).max(2000), orderCode: z.string().trim().max(64).optional() })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('question required')
      // Retrieval from real order state, ownership-scoped for patients.
      const where = parsed.data.orderCode
        ? { orderCode: parsed.data.orderCode, ...(session.patientId ? { patientId: session.patientId } : {}) }
        : session.patientId ? { patientId: session.patientId } : null
      const order = where
        ? await db.order.findFirst({
            where, orderBy: { createdAt: 'desc' },
            include: { items: true, pharmacy: { select: { name: true } }, payment: { select: { status: true } }, delivery: { select: { status: true, etaMinutes: true } } },
          })
        : null
      return supportAnswer({
        question: parsed.data.question, language,
        order: order ? {
          orderCode: order.orderCode, status: order.status, totalPaise: order.totalAmount,
          pharmacyName: order.pharmacy?.name ?? null, fulfilmentType: order.fulfilmentType,
          deliveryStatus: order.delivery?.status ?? null, etaMinutes: order.delivery?.etaMinutes ?? null,
          paymentStatus: order.payment?.status ?? null,
          items: order.items.map((i) => ({ medicineName: i.medicineName, quantity: i.quantity })),
        } : null,
      })
    }
    case 'admin.fraud-signals': {
      const orders = await db.order.findMany({
        orderBy: { createdAt: 'desc' }, take: 500,
        include: { payment: { select: { method: true } }, patient: { select: { user: { select: { phone: true } } } } },
      })
      return fraudSignals(orders.map((o) => ({
        orderCode: o.orderCode, patientId: o.patientId, phone: o.patient?.user?.phone ?? null,
        status: o.status, totalPaise: o.totalAmount, paymentMethod: o.payment?.method ?? null, createdAt: o.createdAt,
      })))
    }
    case 'admin.licence-expiry': {
      const [pharmacies, doctors, labs] = await Promise.all([
        db.pharmacy.findMany({ take: 500, select: { id: true, name: true, verificationStatus: true, licenceExpiryDate: true, licenceNumber: true, drugLicenseNumber: true } }),
        db.doctor.findMany({ take: 500, select: { id: true, verificationStatus: true, licenceExpiryDate: true, licenceNumber: true, registrationNumber: true, user: { select: { name: true } } } }),
        db.lab.findMany({ take: 500, select: { id: true, name: true, verificationStatus: true, licenceExpiryDate: true, licenceNumber: true, licenseNumber: true } }),
      ])
      return licenceExpirySignals([
        ...pharmacies.map((x) => ({ ...x, kind: 'pharmacy' as const })),
        ...doctors.map((x) => ({ id: x.id, kind: 'doctor' as const, name: x.user?.name ?? null, verificationStatus: x.verificationStatus, licenceExpiryDate: x.licenceExpiryDate, licenceNumber: x.licenceNumber, registrationNumber: x.registrationNumber })),
        ...labs.map((x) => ({ ...x, kind: 'lab' as const })),
      ])
    }
    case 'admin.settlement-anomalies': {
      const rows = await db.settlement.findMany({ orderBy: { createdAt: 'desc' }, take: 200 })
      return settlementAnomalies(rows)
    }
    case 'patient.refill-adherence': {
      if (!session.patientId && !isAdmin) return payloadError('No patient linked to your account')
      const rows = session.patientId
        ? await db.refillSchedule.findMany({ where: { patientId: session.patientId, status: 'ACTIVE' }, take: 100 })
        : []
      return refillAdherenceDraft(rows, { language })
    }
    case 'patient.price-generic': {
      const schema = z.object({ medicineId: idSchema })
      const parsed = schema.safeParse(p); if (!parsed.success) return payloadError('medicineId required')
      const source = await db.medicine.findUnique({ where: { id: parsed.data.medicineId } })
      if (!source) return payloadError('Medicine not found')
      const candidates = source.composition
        ? await db.medicine.findMany({ where: { composition: source.composition, id: { not: source.id } }, take: 100 })
        : []
      return priceGenericDraft({ source, candidates, language })
    }
  }
}

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const { kind, language, vendorRequested, payload } = parsed.data
  if (!roleAllowedForKind(kind, session.role)) return forbidden(`Role ${session.role} cannot request ${kind}`)

  const gate = await aiOpsGate({ vendorRequested, patientId: session.patientId ?? null })
  if (!gate.ok) {
    return NextResponse.json(
      { success: false, error: { code: gate.code, message: gate.message, fallback: gate.fallback } },
      { status: gate.status },
    )
  }

  const draft = await buildDraft(kind, payload ?? {}, language, session)
  if (draft instanceof NextResponse) return draft
  assertNoAutoExecute(draft)
  const auditWritten = await writeDraftAudit(db as unknown as AiOpsDb, draft, { userId: session.userId, role: session.role })
  return ok({ draft, auditWritten })
}

export const POST = withObservability(
  { name: 'ai-ops.draft' },
  withRateLimit({ limit: 30, windowSec: 60, name: 'ai-ops-draft', message: 'Too many AI ops requests. Please slow down.' }, handler),
)
