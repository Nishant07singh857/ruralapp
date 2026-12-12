import { describe, expect, it, vi } from 'vitest'
import {
  AI_OPS_KINDS, applyDecision, assertNoAutoExecute, roleAllowedForKind, vendorGate,
  draftOfferReply, stockExpiryAlerts, rxOcrAssistDraft,
  visitSummaryDraft, rxDraft, labReportSummaryDraft, criticalValueAlertDraft,
  routeBatchingSuggestion, etaMessageDraft, supportAnswer, classifySupportIntent,
  fraudSignals, licenceExpirySignals, settlementAnomalies, demandForecastSurfacing,
  refillAdherenceDraft, priceGenericDraft,
} from '@/lib/ai-ops'
import { aiOpsGate, auditEntryForDraft, escalateToHuman, writeDecisionAudit, writeDraftAudit } from '@/lib/ai-ops/server'

const NOW = new Date('2026-12-12T10:00:00Z')

describe('ai-ops core guards', () => {
  it('every kind is role-gated and drafts never auto-send/execute', () => {
    for (const kind of AI_OPS_KINDS) expect(roleAllowedForKind(kind, 'GUEST')).toBe(false)
    expect(roleAllowedForKind('doctor.rx-draft', 'DOCTOR')).toBe(true)
    expect(roleAllowedForKind('doctor.rx-draft', 'PHARMACIST')).toBe(false)
    expect(roleAllowedForKind('admin.settlement-anomalies', 'PHARMACY_ADMIN')).toBe(false)
    const draft = draftOfferReply({ request: { medicineName: 'Paracetamol', quantity: 2 }, inventory: { quantity: 10, sellingPricePaise: 3000 } }, NOW)
    expect(draft.autoSend).toBe(false)
    expect(draft.autoExecute).toBe(false)
    expect(draft.requiresHumanApproval).toBe(true)
    expect(() => assertNoAutoExecute(draft)).not.toThrow()
    expect(() => assertNoAutoExecute({ autoSend: true, autoExecute: false, requiresHumanApproval: true })).toThrow(/AUTO_EXECUTE_FORBIDDEN/)
  })

  it('confidence bands + needsReview below 0.6', () => {
    const low = visitSummaryDraft({}, NOW)
    expect(low.confidence).toBeLessThan(0.6)
    expect(low.needsReview).toBe(true)
    expect(low.confidenceBand).toBe('low')
    const high = criticalValueAlertDraft({ testName: 'CBC', values: [{ name: 'K', value: 6.5, flag: 'CRITICAL' }] }, NOW)
    expect(high.confidenceBand).toBe('high')
    expect(high.needsReview).toBe(false)
  })

  it('decision state machine: approve/escalate/undo paths, invalid rejected', () => {
    expect(applyDecision({ status: 'DRAFT', kind: 'support.answer' }, 'APPROVE')).toEqual({ ok: true, status: 'APPROVED' })
    expect(applyDecision({ status: 'APPROVED', kind: 'support.answer' }, 'UNDO')).toEqual({ ok: true, status: 'UNDONE' })
    expect(applyDecision({ status: 'DRAFT', kind: 'support.answer' }, 'ESCALATE')).toEqual({ ok: true, status: 'ESCALATED' })
    expect(applyDecision({ status: 'REJECTED', kind: 'support.answer' }, 'APPROVE').ok).toBe(false)
    expect(applyDecision({ status: 'UNDONE', kind: 'support.answer' }, 'ESCALATE').ok).toBe(false)
  })

  it('vendor LLM fail-closed without env/DPA/key and without wired adapter', () => {
    expect(vendorGate({}).enabled).toBe(false)
    expect(vendorGate({ AI_OPS_LLM_ENABLED: 'true' }).code).toBe('AI_OPS_VENDOR_NOT_CONFIGURED')
    expect(vendorGate({
      AI_OPS_LLM_ENABLED: 'true', AI_PROVIDER_NAME: 'x', AI_PROVIDER_DPA_CONFIRMED: 'true', AI_PROVIDER_API_KEY: 'k',
    }).code).toBe('AI_OPS_VENDOR_ADAPTER_NOT_WIRED')
  })

  it('gate: deterministic allowed, vendor requested fails closed', async () => {
    await expect(aiOpsGate({})).resolves.toEqual({ ok: true, engine: 'deterministic' })
    const blocked = await aiOpsGate({ vendorRequested: true, patientId: 'p1', env: {} })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.status).toBe(503)
  })
})

describe('ai-ops audit + escalate', () => {
  function fakeDb() {
    return {
      auditLog: { create: vi.fn(async () => ({})) },
      supportTicket: { create: vi.fn(async () => ({ id: 'ticket-1' })) },
      notification: { create: vi.fn(async () => ({})) },
      user: { findMany: vi.fn(async () => [{ id: 'admin-1' }]) },
    }
  }

  it('audit entry is minimised (no draft text) and written', async () => {
    const draft = supportAnswer({ question: 'mera order kahan hai', language: 'hi', order: { orderCode: 'ORD1', status: 'CONFIRMED' } }, NOW)
    const entry = auditEntryForDraft(draft, { userId: 'u1', role: 'PATIENT' })
    expect(entry.action).toBe('AI_OPS_DRAFT_SUPPORT_ANSWER')
    expect(entry.metadata).not.toContain('mera order')
    const db = fakeDb()
    await expect(writeDraftAudit(db, draft, { userId: 'u1', role: 'PATIENT' })).resolves.toBe(true)
    expect(db.auditLog.create).toHaveBeenCalledOnce()
    await writeDecisionAudit(db, { kind: 'support.answer', decision: 'ESCALATE', actor: { userId: 'u1', role: 'PATIENT' }, ticketId: 'ticket-1' })
    expect(db.auditLog.create).toHaveBeenCalledTimes(2)
  })

  it('escalate creates ticket with SLA + admin notification', async () => {
    const db = fakeDb()
    const out = await escalateToHuman(db, {
      actor: { userId: 'u1', role: 'PATIENT' }, kind: 'support.answer',
      category: 'ORDER', priority: 'URGENT', subject: 'help', contextSummary: 'intent=emergency',
    })
    expect(out.ticketId).toBe('ticket-1')
    const arg = (db.supportTicket.create.mock.calls[0] as unknown[])[0] as { data: Record<string, unknown> }
    expect(arg.data.priority).toBe('URGENT')
    expect(arg.data.escalationLevel).toBe(1)
    expect(arg.data.firstResponseDueAt).toBeInstanceOf(Date)
    expect(db.notification.create).toHaveBeenCalledOnce()
  })
})

describe('pharmacy / doctor / lab copilots', () => {
  it('offer reply drafts from inventory, pharmacist approves, expired batch warned', () => {
    const d = draftOfferReply({
      request: { medicineName: 'Metformin', quantity: 2, prescriptionId: 'rx1' },
      inventory: { quantity: 1, sellingPricePaise: 4500, expiryDate: '2026-01-01' },
      pharmacyName: 'Seva Pharmacy',
    }, NOW)
    const data = d.data as { suggestedStatus: string; pharmacistMustApprove: boolean }
    expect(data.suggestedStatus).toBe('PARTIALLY_AVAILABLE')
    expect(data.pharmacistMustApprove).toBe(true)
    expect(d.warnings.join(' ')).toMatch(/expiry has passed/)
    expect(d.warnings.join(' ')).toMatch(/verify it before dispensing/)
  })

  it('stock/expiry alerts: expired critical, low stock, missing expiry', () => {
    const d = stockExpiryAlerts([
      { medicineName: 'A', quantity: 5, expiryDate: '2026-12-01' },
      { medicineName: 'B', quantity: 0, expiryDate: '2027-06-01' },
      { medicineName: 'C', quantity: 50, expiryDate: null },
    ], NOW)
    const alerts = (d.data as { alerts: Array<{ type: string; severity: string }> }).alerts
    expect(alerts[0]).toMatchObject({ type: 'EXPIRED', severity: 'critical' })
    expect(alerts.map((a) => a.type)).toContain('OUT_OF_STOCK')
    expect(alerts.map((a) => a.type)).toContain('EXPIRY_MISSING')
  })

  it('rx OCR assist flags schedule X/H and never auto-dispenses', () => {
    const d = rxOcrAssistDraft({
      doctorName: 'Dr X', doctorRegNumber: null, doctorQualifications: null, patientName: 'P',
      patientAge: null, patientWeight: null, issuedAt: '2026-12-10', diagnosis: null, notes: null,
      medicines: [
        { medicineName: 'Morphine', strength: '10mg', dosage: null, frequency: null, duration: null, quantity: null, instructions: null },
        { medicineName: 'Amoxicillin', strength: '500mg', dosage: '1 cap', frequency: 'TDS', duration: '5 days', quantity: 15, instructions: null },
      ],
    }, { schedules: { Morphine: 'X', Amoxicillin: 'H1' } }, NOW)
    expect((d.data as { autoDispense: boolean }).autoDispense).toBe(false)
    expect(d.warnings.join(' ')).toMatch(/Schedule X/)
    expect(d.warnings.join(' ')).toMatch(/Schedule H1/)
  })

  it('doctor drafts never invent diagnosis or medicines', () => {
    const summary = visitSummaryDraft({ reason: 'fever since 2 days' }, NOW)
    expect((summary.data as { sections: { diagnosis: string } }).sections.diagnosis).toBe('[doctor to fill]')
    const rx = rxDraft({ items: [] }, NOW)
    expect((rx.data as { items: unknown[]; autoPrescribe: boolean }).items).toHaveLength(0)
    expect((rx.data as { autoPrescribe: boolean }).autoPrescribe).toBe(false)
    expect(rx.warnings.join(' ')).toMatch(/no suggestion made/)
  })

  it('lab summary restates values in patient language, critical alert uses lab limits only', () => {
    const summary = labReportSummaryDraft({
      testName: 'CBC', language: 'hi',
      values: [{ name: 'Hb', value: 9, unit: 'g/dL', refLow: 12, refHigh: 15 }],
    }, NOW)
    const text = (summary.data as { draftText: string }).draftText
    expect(text).toContain('Hb: 9 g/dL')
    expect(text).toMatch(/reference range se kam/)
    expect(text).toMatch(/diagnosis nahi/)
    const noCrit = criticalValueAlertDraft({ testName: 'CBC', values: [{ name: 'Hb', value: 9 }] }, NOW)
    expect((noCrit.data as { hasCritical: boolean }).hasCritical).toBe(false)
    const crit = criticalValueAlertDraft({ testName: 'CBC', values: [{ name: 'K', value: 6.5, criticalHigh: 6 }] }, NOW)
    expect((crit.data as { hasCritical: boolean; severity: string }).severity).toBe('critical')
  })
})

describe('delivery + support', () => {
  it('route batching orders by proximity/pincode, ETA draft in language', () => {
    const d = routeBatchingSuggestion([
      { deliveryId: 'd1', orderCode: 'O1', pincode: '110001', latitude: 28.61, longitude: 77.20, status: 'ACCEPTED' },
      { deliveryId: 'd2', orderCode: 'O2', pincode: '110002', latitude: 28.70, longitude: 77.30, status: 'ACCEPTED' },
      { deliveryId: 'd3', orderCode: 'O3', pincode: '110001', latitude: 28.612, longitude: 77.202, status: 'ACCEPTED' },
      { deliveryId: 'd4', orderCode: 'O4', status: 'DELIVERED' },
    ], NOW)
    const order = (d.data as { suggestedOrder: Array<{ deliveryId: string }> }).suggestedOrder
    expect(order.map((o) => o.deliveryId)).toEqual(['d1', 'd3', 'd2'])
    const eta = etaMessageDraft({ orderCode: 'O1', etaMinutes: 25, language: 'mr' }, NOW)
    expect((eta.data as { draftMessage: string }).draftMessage).toContain('25')
    expect((eta.data as { partnerMustSend: boolean }).partnerMustSend).toBe(true)
  })

  it('support answers from fixture order state in picker languages', () => {
    const order = {
      orderCode: 'ORD-42', status: 'OUT_FOR_DELIVERY', etaMinutes: 20,
      items: [{ medicineName: 'Paracetamol', quantity: 2 }],
    }
    const hi = supportAnswer({ question: 'mera order kahan hai?', language: 'hi', order }, NOW)
    expect(hi.data.answer).toContain('ORD-42')
    expect(hi.data.answer).toContain('Paracetamol ×2')
    expect(hi.data.answer).toContain('20')
    expect(hi.data.escalate).toBe(false)
    const ta = supportAnswer({ question: 'where is my order?', language: 'ta', order }, NOW)
    expect(ta.data.language).toBe('ta')
    expect(ta.data.answer).toContain('ORD-42')
  })

  it('support escalates emergency/medical/unknown/no-order with context', () => {
    expect(classifySupportIntent('chest pain ho raha hai').intent).toBe('emergency')
    const emergency = supportAnswer({ question: 'chest pain', language: 'en' }, NOW)
    expect(emergency.data.answer).toContain('112')
    expect(emergency.data.escalation?.priority).toBe('URGENT')
    const medical = supportAnswer({ question: 'which medicine should I take for fever, dose batao', language: 'en' }, NOW)
    expect(medical.data.escalate).toBe(true)
    expect(medical.data.answer).toMatch(/cannot diagnose/)
    const noOrder = supportAnswer({ question: 'mera order kahan hai', language: 'hi', order: null }, NOW)
    expect(noOrder.data.escalate).toBe(true)
    expect(noOrder.confidence).toBeLessThan(0.6)
    expect(noOrder.data.escalation?.contextSummary).not.toContain('mera order')
  })
})

describe('admin anomaly detectors + patient suggestions', () => {
  it('fraud signals: velocity, cancellations, high-value COD, shared phone masked', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
      orderCode: `O${i}`, patientId: 'p1', phone: '9876543210',
      status: i < 3 ? 'CANCELLED' : 'CONFIRMED', totalPaise: 10000,
      paymentMethod: 'UPI', createdAt: NOW,
    }))
    rows.push({ orderCode: 'BIG', patientId: 'p2', phone: '9000000000', status: 'CONFIRMED', totalPaise: 600000, paymentMethod: 'COD', createdAt: NOW })
    const d = fraudSignals(rows, NOW)
    const types = (d.data as { signals: Array<{ type: string }> }).signals.map((s) => s.type)
    expect(types).toContain('ORDER_VELOCITY')
    expect(types).toContain('HIGH_CANCELLATION_RATE')
    expect(types).toContain('HIGH_VALUE_COD')
    expect(JSON.stringify(d.data)).not.toContain('9876543210')
  })

  it('licence expiry + settlement anomalies + demand forecast', () => {
    const lic = licenceExpirySignals([
      { id: 'ph1', kind: 'pharmacy', name: 'A', verificationStatus: 'APPROVED', licenceExpiryDate: '2026-12-01' },
      { id: 'ph2', kind: 'pharmacy', name: 'B', verificationStatus: 'APPROVED', licenceExpiryDate: '2027-12-01' },
      { id: 'dr1', kind: 'doctor', name: 'Dr', verificationStatus: 'APPROVED', licenceExpiryDate: null },
    ], NOW)
    const licSignals = (lic.data as { signals: Array<{ id: string; state: string }> }).signals
    expect(licSignals.map((s) => s.id)).toEqual(expect.arrayContaining(['ph1', 'dr1']))
    expect(licSignals.map((s) => s.id)).not.toContain('ph2')

    const settle = settlementAnomalies([{
      id: 's1', pharmacyId: 'ph1', status: 'DRAFT', orderCount: 10,
      grossPaise: 100000, deliveryFeePaise: 5000, refundPaise: 120000,
      commissionPaise: 10000, gstOnCommissionPaise: 1800, tdsPaise: 100, netPayablePaise: 999,
    }], NOW)
    const types = (settle.data as { anomalies: Array<{ type: string }> }).anomalies.map((a) => a.type)
    expect(types).toContain('NET_MISMATCH')
    expect(types).toContain('REFUND_EXCEEDS_GROSS')

    const demand = demandForecastSurfacing([{ medicineName: 'Metformin', currentStock: 5, sold30d: 90 }], NOW)
    expect((demand.data as { forecasts: Array<{ recommendation: string }> }).forecasts[0].recommendation).toBe('RESTOCK_URGENT')
  })

  it('refill adherence + generic price suggestion never auto-order/substitute', () => {
    const refill = refillAdherenceDraft([
      { id: 'r1', medicineName: 'Metformin', nextDueAt: '2026-12-10', status: 'ACTIVE' },
      { id: 'r2', medicineName: 'Amlodipine', nextDueAt: '2027-01-20', status: 'ACTIVE' },
    ], { language: 'hi' }, NOW)
    expect((refill.data as { autoOrder: boolean; dueCount: number }).autoOrder).toBe(false)
    expect((refill.data as { dueCount: number }).dueCount).toBe(1)

    const generic = priceGenericDraft({
      source: { id: 'm1', name: 'BrandPara', composition: 'Paracetamol', strength: '500mg', form: 'tablet', packSize: '10 tablets', mrp: 5000, schedule: 'OTC' },
      candidates: [{ id: 'm2', name: 'GenericPara', composition: 'Paracetamol', strength: '500mg', form: 'tablet', packSize: '10 tablets', mrp: 2000, schedule: 'OTC' }],
    }, NOW)
    expect((generic.data as { neverAutoSubstitute: boolean; cheapestSavingsPaise: number }).neverAutoSubstitute).toBe(true)
    expect((generic.data as { cheapestSavingsPaise: number }).cheapestSavingsPaise).toBe(3000)
  })
})
