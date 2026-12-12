// Admin ops surfacing: fraud signals, licence expiry, settlement
// anomalies, demand forecast. Signals only — admin investigates; nothing
// is blocked, held, or paid by AI ops.
import { makeDraft, type AiOpsDraft } from './core'
import { licenceExpiryState, type LicenceFields } from '@/lib/licence'

export interface FraudOrderRow {
  orderCode: string
  patientId?: string | null
  phone?: string | null
  status: string
  totalPaise: number | bigint
  paymentMethod?: string | null
  createdAt: string | Date
}

export function fraudSignals(orders: FraudOrderRow[], now = new Date()): AiOpsDraft {
  const signals: Array<Record<string, unknown>> = []
  const byPatient = new Map<string, FraudOrderRow[]>()
  const byPhone = new Map<string, Set<string>>()
  for (const o of orders) {
    if (o.patientId) byPatient.set(o.patientId, [...(byPatient.get(o.patientId) ?? []), o])
    if (o.phone && o.patientId) {
      const s = byPhone.get(o.phone) ?? new Set()
      s.add(o.patientId); byPhone.set(o.phone, s)
    }
    const total = Number(o.totalPaise)
    if (String(o.paymentMethod ?? '').toUpperCase() === 'COD' && total >= 500000) {
      signals.push({ type: 'HIGH_VALUE_COD', severity: 'medium', orderCode: o.orderCode, totalPaise: total, detail: 'COD order ≥ ₹5,000 — verify before dispatch.' })
    }
  }
  for (const [patientId, rows] of byPatient) {
    const cancelled = rows.filter((r) => ['CANCELLED', 'REJECTED', 'FAILED'].includes(r.status)).length
    if (rows.length >= 4 && cancelled / rows.length >= 0.5) {
      signals.push({ type: 'HIGH_CANCELLATION_RATE', severity: 'medium', patientId, orders: rows.length, cancelled, detail: '≥50% of recent orders cancelled/rejected/failed.' })
    }
    const last24h = rows.filter((r) => now.getTime() - new Date(r.createdAt).getTime() <= 86400000).length
    if (last24h >= 5) signals.push({ type: 'ORDER_VELOCITY', severity: 'high', patientId, orders24h: last24h, detail: '≥5 orders in 24h from one patient.' })
  }
  for (const [phone, patients] of byPhone) {
    if (patients.size >= 3) signals.push({ type: 'SHARED_PHONE_MULTI_ACCOUNT', severity: 'medium', phoneLast4: phone.slice(-4), accounts: patients.size, detail: 'Same phone across ≥3 patient accounts (phone shown masked).' })
  }
  return makeDraft({
    kind: 'admin.fraud-signals',
    confidence: orders.length ? 0.8 : 0.4,
    sources: [`orders:${orders.length}`],
    warnings: ['Signals are heuristics for human investigation — never auto-block an account/order from these.'],
    now,
    data: { signals, signalCount: signals.length },
  })
}

export interface LicenceEntity extends LicenceFields {
  id: string
  kind: 'pharmacy' | 'doctor' | 'lab'
  name?: string | null
}

export function licenceExpirySignals(entities: LicenceEntity[], now = new Date()): AiOpsDraft {
  const signals = entities
    .map((e) => ({ id: e.id, kind: e.kind, name: e.name ?? null, verificationStatus: e.verificationStatus ?? null, state: licenceExpiryState(e, now) }))
    .filter((s) => s.state !== 'VALID')
    .map((s) => ({
      ...s,
      severity: s.state === 'EXPIRED' ? 'critical' : s.state === 'EXPIRING_SOON' ? 'high' : 'medium',
      action: s.state === 'EXPIRED' ? 'Licence expired — admin verifies renewal; trading gate already blocks.' : s.state === 'EXPIRING_SOON' ? 'Renewal due within 30 days — chase documents.' : 'Expiry date missing — admin records it from licence document.',
    }))
  return makeDraft({
    kind: 'admin.licence-expiry',
    confidence: entities.length ? 0.95 : 0.4,
    sources: [`entities:${entities.length}`],
    warnings: [],
    now,
    data: { signals, signalCount: signals.length },
  })
}

export interface SettlementRow {
  id: string
  pharmacyId: string
  status: string
  orderCount: number
  grossPaise: number | bigint
  deliveryFeePaise: number | bigint
  refundPaise: number | bigint
  commissionPaise: number | bigint
  gstOnCommissionPaise: number | bigint
  tdsPaise: number | bigint
  netPayablePaise: number | bigint
}

export function settlementAnomalies(rows: SettlementRow[], now = new Date()): AiOpsDraft {
  const anomalies: Array<Record<string, unknown>> = []
  const commissionRatios: number[] = []
  for (const r of rows) {
    const gross = Number(r.grossPaise), refund = Number(r.refundPaise), commission = Number(r.commissionPaise)
    const expectedNet = gross + Number(r.deliveryFeePaise) - refund - commission - Number(r.gstOnCommissionPaise) - Number(r.tdsPaise)
    if (expectedNet !== Number(r.netPayablePaise)) {
      anomalies.push({ type: 'NET_MISMATCH', severity: 'critical', settlementId: r.id, pharmacyId: r.pharmacyId, expectedNetPaise: expectedNet, actualNetPaise: Number(r.netPayablePaise), detail: 'Net payable does not recompute from components — finance reconciles before payout.' })
    }
    if (refund > gross && gross >= 0) anomalies.push({ type: 'REFUND_EXCEEDS_GROSS', severity: 'high', settlementId: r.id, pharmacyId: r.pharmacyId, grossPaise: gross, refundPaise: refund })
    if (Number(r.netPayablePaise) < 0) anomalies.push({ type: 'NEGATIVE_NET', severity: 'medium', settlementId: r.id, pharmacyId: r.pharmacyId, netPayablePaise: Number(r.netPayablePaise), detail: 'Pharmacy owes platform — confirm recovery plan.' })
    if (r.orderCount === 0 && gross !== 0) anomalies.push({ type: 'GROSS_WITHOUT_ORDERS', severity: 'high', settlementId: r.id, pharmacyId: r.pharmacyId })
    if (gross > 0) commissionRatios.push(commission / gross)
  }
  if (commissionRatios.length >= 4) {
    const sorted = [...commissionRatios].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    rows.forEach((r) => {
      const gross = Number(r.grossPaise)
      if (gross > 0 && median > 0) {
        const ratio = Number(r.commissionPaise) / gross
        if (ratio > median * 2 || ratio < median / 2) {
          anomalies.push({ type: 'COMMISSION_RATIO_OUTLIER', severity: 'medium', settlementId: r.id, pharmacyId: r.pharmacyId, commissionRatio: Math.round(ratio * 10000) / 10000, medianRatio: Math.round(median * 10000) / 10000 })
        }
      }
    })
  }
  return makeDraft({
    kind: 'admin.settlement-anomalies',
    confidence: rows.length ? 0.92 : 0.4,
    sources: [`settlements:${rows.length}`],
    warnings: ['Anomalies never hold/release payment automatically — finance decides in the settlement flow.'],
    now,
    data: { anomalies, anomalyCount: anomalies.length },
  })
}

export interface DemandRow { medicineName: string; currentStock: number; sold30d: number }

/** Deterministic surfacing of the existing demand-forecast rule (7-day
 *  projection from 30-day sales). Vendor narrative stays fail-closed. */
export function demandForecastSurfacing(rows: DemandRow[], now = new Date()): AiOpsDraft {
  const forecasts = rows.map((r) => {
    const predictedDemand7d = Math.round((r.sold30d / 30) * 7)
    const recommendation =
      predictedDemand7d > r.currentStock ? 'RESTOCK_URGENT'
      : predictedDemand7d >= r.currentStock * 0.6 && predictedDemand7d > 0 ? 'RESTOCK_SOON'
      : r.currentStock > predictedDemand7d * 3 && r.currentStock > 20 ? 'OVERSTOCK' : 'OK'
    return { medicineName: r.medicineName, currentStock: r.currentStock, sold30d: r.sold30d, predictedDemand7d, recommendation }
  }).sort((a, b) => b.predictedDemand7d - a.predictedDemand7d)
  return makeDraft({
    kind: 'admin.demand-forecast',
    confidence: rows.length ? 0.75 : 0.4,
    sources: [`medicines:${rows.length}`, 'rule:7d-from-30d-sales'],
    warnings: ['Rule-based projection, not a guarantee. Pharmacist decides ordering; no PO is placed.'],
    now,
    data: { forecasts, urgentCount: forecasts.filter((f) => f.recommendation === 'RESTOCK_URGENT').length },
  })
}
