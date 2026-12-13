import { describe, expect, it } from 'vitest'
import {
  ADMIN_CREATABLE_ROLES, canAdminCreateRole, generateTemporaryPassword,
  isMustChangePasswordExempt, mustChangePasswordBlocks, profileKindForRole,
  validateNewPassword,
} from '@/lib/admin-create-user'
import { ALL_ROLES } from '@/lib/role-home'

describe('admin create user: temporary password', () => {
  it('generates 16 chars with every class, no look-alike characters', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generateTemporaryPassword()
      expect(pw).toHaveLength(16)
      expect(pw).toMatch(/[A-Z]/)
      expect(pw).toMatch(/[a-z]/)
      expect(pw).toMatch(/\d/)
      expect(pw).toMatch(/[@#%*+\-=?]/)
      expect(pw).not.toMatch(/[0O1lI]/)
    }
  })
  it('is not predictable across calls', () => {
    const seen = new Set(Array.from({ length: 100 }, () => generateTemporaryPassword()))
    expect(seen.size).toBe(100)
  })
})

describe('admin create user: who may create whom', () => {
  it('every app role is creatable', () => {
    expect([...ADMIN_CREATABLE_ROLES]).toEqual([...ALL_ROLES])
    for (const role of ALL_ROLES) expect(canAdminCreateRole('SUPER_ADMIN', role)).toBe(true)
  })
  it('plain ADMIN cannot mint ADMIN/SUPER_ADMIN, can mint operational roles', () => {
    expect(canAdminCreateRole('ADMIN', 'ADMIN')).toBe(false)
    expect(canAdminCreateRole('ADMIN', 'SUPER_ADMIN')).toBe(false)
    for (const role of ['PATIENT', 'DOCTOR', 'PHARMACY_ADMIN', 'LAB_ADMIN', 'DELIVERY_PARTNER', 'SUPPORT_AGENT']) {
      expect(canAdminCreateRole('ADMIN', role)).toBe(true)
    }
  })
  it('non-admins and unknown roles are refused', () => {
    expect(canAdminCreateRole('DOCTOR', 'PATIENT')).toBe(false)
    expect(canAdminCreateRole('ADMIN', 'WIZARD')).toBe(false)
    expect(canAdminCreateRole('SUPER_ADMIN', '')).toBe(false)
  })
  it('profile kind per role', () => {
    expect(profileKindForRole('PATIENT')).toBe('patient')
    expect(profileKindForRole('DOCTOR')).toBe('doctor')
    expect(profileKindForRole('PHARMACY_ADMIN')).toBe('pharmacy')
    expect(profileKindForRole('LAB_ADMIN')).toBe('lab')
    expect(profileKindForRole('DELIVERY_PARTNER')).toBe('delivery')
    expect(profileKindForRole('PHARMACIST')).toBeNull()
    expect(profileKindForRole('ADMIN')).toBeNull()
  })
})

describe('must-change-password gate', () => {
  it('blocks other APIs while flag set', () => {
    for (const [m, p] of [
      ['GET', '/api/v1/orders'], ['POST', '/api/v1/orders'],
      ['GET', '/api/v1/admin/users'], ['POST', '/api/v1/admin/users'],
      ['POST', '/api/v1/auth/switch-role'], ['GET', '/api/v1/profile'],
    ] as const) {
      expect(mustChangePasswordBlocks(true, m, p)).toBe(true)
    }
  })
  it('exempts only change-password, logout, refresh, universal shell', () => {
    expect(isMustChangePasswordExempt('POST', '/api/v1/auth/change-password')).toBe(true)
    expect(isMustChangePasswordExempt('POST', '/api/v1/auth/logout')).toBe(true)
    expect(isMustChangePasswordExempt('POST', '/api/v1/auth/refresh')).toBe(true)
    expect(isMustChangePasswordExempt('GET', '/api/v1/auth/universal')).toBe(true)
    // wrong method on an exempt path is still blocked
    expect(mustChangePasswordBlocks(true, 'GET', '/api/v1/auth/change-password')).toBe(true)
    expect(mustChangePasswordBlocks(true, 'POST', '/api/v1/auth/universal')).toBe(true)
    // look-alike paths do not slip through
    expect(mustChangePasswordBlocks(true, 'POST', '/api/v1/auth/change-password/extra')).toBe(true)
  })
  it('flag off / non-API paths never block', () => {
    expect(mustChangePasswordBlocks(false, 'GET', '/api/v1/orders')).toBe(false)
    expect(mustChangePasswordBlocks(undefined, 'GET', '/api/v1/orders')).toBe(false)
    expect(mustChangePasswordBlocks(true, 'GET', '/admin')).toBe(false)
  })
})

describe('new password policy', () => {
  it('accepts 8+ chars with letter and digit', () => {
    expect(validateNewPassword('gaav1234').ok).toBe(true)
  })
  it('rejects short, letter-only, digit-only', () => {
    expect(validateNewPassword('abc123').ok).toBe(false)
    expect(validateNewPassword('abcdefgh').ok).toBe(false)
    expect(validateNewPassword('12345678').ok).toBe(false)
  })
  it('re-entering the temporary password does not clear the gate', () => {
    const temp = generateTemporaryPassword()
    const r = validateNewPassword(temp, temp)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('PASSWORD_UNCHANGED')
  })
})
