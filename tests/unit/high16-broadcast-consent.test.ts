import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  quoteBlockReason,
  validateQuoteInput,
  selectBlockReason,
  canRevealPatientToPharmacy,
} from '@/lib/broadcast'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const NOW = new Date('2026-12-16T12:00:00Z')
const future = new Date(NOW.getTime() + 60 * 60 * 1000)
const past = new Date(NOW.getTime() - 60 * 1000)

describe('HIGH-16 quote only after patient OTP consent', () => {
  it('PENDING_CONSENT cannot be quoted (bypass fails)', () => {
    expect(quoteBlockReason({ status: 'PENDING_CONSENT' }, NOW)).toMatchObject({
      ok: false,
      code: 'CONSENT_PENDING',
    })
  })
  it('unknown/garbage status fails closed', () => {
    for (const status of ['SELECTED', 'CONVERTED', 'EXPIRED', 'CANCELLED', 'WHATEVER', '', null]) {
      expect(quoteBlockReason({ status }, NOW).ok).toBe(false)
    }
  })
  it('OPEN/RESPONDED (post-consent) can be quoted; expired request cannot', () => {
    expect(quoteBlockReason({ status: 'OPEN' }, NOW).ok).toBe(true)
    expect(quoteBlockReason({ status: 'RESPONDED' }, NOW).ok).toBe(true)
    expect(quoteBlockReason({ status: 'OPEN', expiresAt: past }, NOW)).toMatchObject({
      ok: false,
      code: 'REQUEST_EXPIRED',
    })
  })
})

describe('HIGH-16 quote price/qty validation', () => {
  it('rejects negative and zero price/qty', () => {
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: 1, price: -500 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: 1, price: 0 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: -2, price: 500 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: 0, price: 500 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'NOT_AVAILABLE', quantity: -1 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'NOT_AVAILABLE', price: -1 }, NOW).ok).toBe(false)
  })
  it('rejects fractional price/qty and missing price/qty for available quotes', () => {
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: 1.5, price: 500 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: 1, price: 10.5 }, NOW).ok).toBe(false)
    expect(validateQuoteInput({ status: 'AVAILABLE', quantity: 1 }, NOW)).toMatchObject({ code: 'PRICE_REQUIRED' })
    expect(validateQuoteInput({ status: 'PARTIALLY_AVAILABLE', price: 500 }, NOW)).toMatchObject({ code: 'QUANTITY_REQUIRED' })
    expect(validateQuoteInput({ status: 'CAN_SOURCE' }, NOW).ok).toBe(false)
  })
  it('rejects born-expired / far-future quote expiry', () => {
    expect(
      validateQuoteInput({ status: 'AVAILABLE', quantity: 1, price: 500, expiresAt: past.toISOString() }, NOW).ok,
    ).toBe(false)
    expect(
      validateQuoteInput(
        { status: 'AVAILABLE', quantity: 1, price: 500, expiresAt: new Date(NOW.getTime() + 30 * 864e5).toISOString() },
        NOW,
      ).ok,
    ).toBe(false)
  })
  it('accepts a valid quote; NOT_AVAILABLE stores no price/qty', () => {
    const okQuote = validateQuoteInput({ status: 'AVAILABLE', quantity: '2', price: 15000 }, NOW)
    expect(okQuote).toMatchObject({ ok: true, quote: { quantity: 2, pricePaise: 15000n } })
    const na = validateQuoteInput({ status: 'NOT_AVAILABLE', quantity: 5, price: 999 }, NOW)
    expect(na).toMatchObject({ ok: true, quote: { quantity: null, pricePaise: null } })
  })
})

const validResponse = {
  id: 'resp1',
  status: 'AVAILABLE',
  quantity: 2,
  price: 15000n,
  expiresAt: future,
  selected: false,
}

describe('HIGH-16 single selection, phone to one pharmacy only', () => {
  it('selects a valid unexpired available response', () => {
    expect(
      selectBlockReason({ requestStatus: 'RESPONDED', response: validResponse, selectedResponseId: null }, NOW).ok,
    ).toBe(true)
  })
  it('rejects NOT_AVAILABLE and expired responses', () => {
    expect(
      selectBlockReason(
        { requestStatus: 'RESPONDED', response: { ...validResponse, status: 'NOT_AVAILABLE' }, selectedResponseId: null },
        NOW,
      ),
    ).toMatchObject({ ok: false, code: 'RESPONSE_NOT_AVAILABLE' })
    expect(
      selectBlockReason(
        { requestStatus: 'RESPONDED', response: { ...validResponse, expiresAt: past }, selectedResponseId: null },
        NOW,
      ),
    ).toMatchObject({ ok: false, code: 'RESPONSE_EXPIRED' })
  })
  it('rejects legacy negative/zero-priced quotes at selection', () => {
    for (const price of [-100n, 0n, null]) {
      expect(
        selectBlockReason(
          { requestStatus: 'OPEN', response: { ...validResponse, price }, selectedResponseId: null },
          NOW,
        ).ok,
      ).toBe(false)
    }
  })
  it('re-selecting a DIFFERENT pharmacy after selection is blocked (no second phone reveal)', () => {
    expect(
      selectBlockReason(
        { requestStatus: 'SELECTED', response: { ...validResponse, id: 'resp2' }, selectedResponseId: 'resp1' },
        NOW,
      ),
    ).toMatchObject({ ok: false, code: 'ALREADY_SELECTED' })
    // Even if status was somehow not updated, an existing selection blocks.
    expect(
      selectBlockReason(
        { requestStatus: 'RESPONDED', response: { ...validResponse, id: 'resp2' }, selectedResponseId: 'resp1' },
        NOW,
      ).ok,
    ).toBe(false)
  })
  it('re-selecting the SAME response is idempotent, not a new reveal', () => {
    expect(
      selectBlockReason(
        {
          requestStatus: 'SELECTED',
          response: { ...validResponse, selected: true },
          selectedResponseId: 'resp1',
        },
        NOW,
      ),
    ).toMatchObject({ ok: true, alreadySelected: true })
  })
  it('no selection before consent', () => {
    expect(
      selectBlockReason({ requestStatus: 'PENDING_CONSENT', response: validResponse, selectedResponseId: null }, NOW),
    ).toMatchObject({ ok: false, code: 'CONSENT_PENDING' })
  })
  it('reveal: only the single selected pharmacy; legacy multi-selected reveals to nobody', () => {
    const req = {
      status: 'SELECTED',
      responses: [
        { pharmacyId: 'p1', selected: true },
        { pharmacyId: 'p2', selected: false },
      ],
    }
    expect(canRevealPatientToPharmacy(req, 'p1')).toBe(true)
    expect(canRevealPatientToPharmacy(req, 'p2')).toBe(false)
    expect(canRevealPatientToPharmacy({ ...req, status: 'RESPONDED' }, 'p1')).toBe(false)
    const legacy = {
      status: 'SELECTED',
      responses: [
        { pharmacyId: 'p1', selected: true },
        { pharmacyId: 'p2', selected: true },
      ],
    }
    expect(canRevealPatientToPharmacy(legacy, 'p1')).toBe(false)
    expect(canRevealPatientToPharmacy(legacy, 'p2')).toBe(false)
  })
})

describe('HIGH-16 routes are wired to the guards', () => {
  it('responses route gates on consent + validated quote', () => {
    const src = read('src/app/api/v1/medicine-requests/[id]/responses/route.ts')
    expect(src).toContain('quoteBlockReason(request)')
    expect(src).toContain('validateQuoteInput(body)')
    expect(src).not.toContain('parseInt(body.quantity)')
  })
  it('select route uses guard + CAS claim, never deselects previous', () => {
    const src = read('src/app/api/v1/medicine-requests/[id]/select/route.ts')
    expect(src).toContain('selectBlockReason')
    expect(src).toContain("status: { in: ['OPEN', 'RESPONDED'] }")
    expect(src).toContain('phoneRevealedToPharmacyId')
    expect(src).not.toContain('selected: false')
  })
  it('list/detail reveal uses canRevealPatientToPharmacy', () => {
    expect(read('src/app/api/v1/medicine-requests/route.ts')).toContain('canRevealPatientToPharmacy(request, pharmacyId)')
    expect(read('src/app/api/v1/medicine-requests/[id]/route.ts')).toContain('canRevealPatientToPharmacy(request, pharmacyId)')
  })
})
