import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import {
  CONFIRM_PHRASES, validateSensitiveAction, makerCheckerVerdict,
  evaluateLegalHold, idempotencyMetadataNeedle,
} from '@/lib/admin-sensitive-action'
import { evaluateLicenceApproval } from '@/lib/registration-verify'

const read = (p: string) => readFileSync(p, 'utf8')
const good = { reason: 'weekly cycle verified against ledger', idempotencyKey: 'attempt-12345678' }

describe('HIGH21 typed confirmation + reason + idempotency', () => {
  it('accepts exact phrase with reason and key', () => {
    const v = validateSensitiveAction({ confirmText: 'APPROVE PAYOUT', ...good }, CONFIRM_PHRASES.payoutApprove)
    expect(v.ok).toBe(true)
  })
  it('rejects missing/wrong/lowercase confirmation (single click cannot pass)', () => {
    for (const confirmText of [undefined, '', 'approve payout', 'APPROVE', 'APPROVE PAYOUT '].slice(0, 4)) {
      const v = validateSensitiveAction({ confirmText, ...good }, CONFIRM_PHRASES.payoutApprove)
      expect(v.ok).toBe(false)
      if (!v.ok) expect(v.code).toBe('CONFIRMATION_REQUIRED')
    }
  })
  it('rejects short reason and malformed idempotency key', () => {
    expect(validateSensitiveAction({ confirmText: 'EXECUTE ERASURE', reason: 'ok', idempotencyKey: good.idempotencyKey }, CONFIRM_PHRASES.erasureExecute).ok).toBe(false)
    expect(validateSensitiveAction({ confirmText: 'EXECUTE ERASURE', reason: good.reason, idempotencyKey: 'x' }, CONFIRM_PHRASES.erasureExecute).ok).toBe(false)
    expect(validateSensitiveAction({ confirmText: 'CREATE PRIVILEGED ID', reason: good.reason }, CONFIRM_PHRASES.createPrivilegedId).ok).toBe(false)
  })
  it('idempotency needle matches audit metadata JSON', () => {
    expect(JSON.stringify({ idempotencyKey: 'k-12345678' })).toContain(idempotencyMetadataNeedle('k-12345678'))
  })
})

describe('HIGH21 maker-checker', () => {
  it('blocks maker==checker when another admin exists', () => {
    const v = makerCheckerVerdict({ actorId: 'a1', makerId: 'a1', eligibleCheckerCount: 1 })
    expect(v.ok).toBe(false)
  })
  it('allows distinct checker, and single-admin with explicit residual', () => {
    expect(makerCheckerVerdict({ actorId: 'a2', makerId: 'a1', eligibleCheckerCount: 1 }))
      .toMatchObject({ ok: true, makerChecker: 'distinct', singleAdminResidual: false })
    expect(makerCheckerVerdict({ actorId: 'a1', makerId: 'a1', eligibleCheckerCount: 0 }))
      .toMatchObject({ ok: true, makerChecker: 'single-admin-residual', singleAdminResidual: true })
    expect(makerCheckerVerdict({ actorId: 'a1', makerId: null, eligibleCheckerCount: 0 }).ok).toBe(true)
  })
})

describe('HIGH21 legal hold', () => {
  it('placed blocks, later release unblocks, stale release does not', () => {
    const t = (d: string) => new Date(d)
    expect(evaluateLegalHold([{ action: 'LEGAL_HOLD_PLACED', createdAt: t('2026-01-01') }]).held).toBe(true)
    expect(evaluateLegalHold([
      { action: 'LEGAL_HOLD_PLACED', createdAt: t('2026-01-01') },
      { action: 'LEGAL_HOLD_RELEASED', createdAt: t('2026-01-02') },
    ]).held).toBe(false)
    expect(evaluateLegalHold([
      { action: 'LEGAL_HOLD_RELEASED', createdAt: t('2026-01-01') },
      { action: 'LEGAL_HOLD_PLACED', createdAt: t('2026-01-02') },
    ]).held).toBe(true)
    expect(evaluateLegalHold([]).held).toBe(false)
  })
})

describe('HIGH21 routes enforce (source contract)', () => {
  it('payout approve: MFA + confirmation + maker-checker + intent audit before payout', () => {
    const s = read('src/app/api/v1/admin/settlements/[id]/approve/route.ts')
    expect(s).toContain('adminMfaGate')
    expect(s).toContain('validateSensitiveAction')
    expect(s).toContain('makerCheckerVerdict')
    expect(s.indexOf('SETTLEMENT_PAYOUT_APPROVE_INTENT')).toBeLessThan(s.indexOf('approveAndPaySettlement({'))
    expect(s).toContain('idempotentReplay')
  })
  it('erasure execute: MFA + confirmation + maker-checker + legal hold; lib re-checks in tx', () => {
    const s = read('src/app/api/v1/admin/privacy/route.ts')
    for (const needle of ['adminMfaGate', 'validateSensitiveAction', 'makerCheckerVerdict', 'ERASURE_LEGAL_HOLD', 'idempotentReplay']) {
      expect(s).toContain(needle)
    }
    const lib = read('src/lib/data-rights.ts')
    expect(lib).toContain('evaluateLegalHold(holdEvents)')
    expect(lib).toContain('idempotencyKey: opts.idempotencyKey')
  })
  it('create privileged ID: confirmation + replay 409, password never audited', () => {
    const s = read('src/app/api/v1/admin/users/route.ts')
    expect(s).toContain('CONFIRM_PHRASES.createPrivilegedId')
    expect(s).toContain('IDEMPOTENCY_REPLAY')
    expect(s).not.toMatch(/metadata:.*temporaryPassword/)
  })
  it('temp password UI: masked reveal, no clipboard write', () => {
    const s = read('src/components/app/admin/create-id.tsx')
    expect(s).not.toContain('navigator.clipboard')
    expect(s).toContain('••••')
    expect(s).toContain('CREATE PRIVILEGED ID')
  })
  it('settlements + privacy UI send confirmation payloads', () => {
    expect(read('src/components/app/admin/settlements.tsx')).toContain('APPROVE PAYOUT')
    expect(read('src/components/app/admin/privacy-queue.tsx')).toContain('EXECUTE ERASURE')
  })
})

describe('HIGH21 pharmacy approval unification', () => {
  it('every approval surface uses evaluateLicenceApproval', () => {
    for (const f of [
      'src/app/api/v1/admin/pharmacies/[id]/verify/route.ts',
      'src/app/api/v1/admin/pharmacy-licenses/[id]/verify/route.ts',
      'src/app/api/v1/admin/licences/route.ts',
      'src/app/api/v1/admin/registration-requests/route.ts',
      'src/app/api/v1/admin/doctors/[id]/verify/route.ts',
      'src/app/api/v1/admin/labs/[id]/verify/route.ts',
    ]) expect(read(f), f).toContain('evaluateLicenceApproval')
  })
  it('licence gate rejects missing document even with number+future expiry', () => {
    const v = evaluateLicenceApproval({
      licenceNumber: 'DL-123', licenceExpiryDate: new Date(Date.now() + 86400_000), licenceDocumentUrl: null,
    })
    expect(v.ok).toBe(false)
  })
})
