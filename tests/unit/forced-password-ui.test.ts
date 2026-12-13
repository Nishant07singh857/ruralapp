import { describe, expect, it } from 'vitest'
import { forcedPasswordProblem } from '@/components/app/auth/forced-password-change'
import { creatableRolesFor, createIdFieldsForRole } from '@/components/app/admin/create-id'
import { ALL_ROLES, resolveLanding } from '@/lib/role-home'

describe('forced password change (first login, admin-created ID)', () => {
  it('mirrors the server policy: 8+, letter+digit, different from temp, confirm matches', () => {
    expect(forcedPasswordProblem('Temp@1234', 'short1', 'short1')).toBe('tooShort')
    expect(forcedPasswordProblem('Temp@1234', 'onlyletters', 'onlyletters')).toBe('weak')
    expect(forcedPasswordProblem('Temp@1234', '12345678', '12345678')).toBe('weak')
    expect(forcedPasswordProblem('Temp@1234', 'Temp@1234', 'Temp@1234')).toBe('unchanged')
    expect(forcedPasswordProblem('Temp@1234', 'MeraPass1', 'MeraPass2')).toBe('mismatch')
    expect(forcedPasswordProblem('Temp@1234', 'MeraPass1', 'MeraPass1')).toBeNull()
  })
})

describe('admin create-ID UI rules', () => {
  it('super admin can create every role; plain admin cannot mint admins', () => {
    expect(creatableRolesFor('SUPER_ADMIN')).toEqual([...ALL_ROLES])
    const adminRoles = creatableRolesFor('ADMIN')
    expect(adminRoles).not.toContain('ADMIN')
    expect(adminRoles).not.toContain('SUPER_ADMIN')
    expect(adminRoles).toContain('DOCTOR')
    expect(creatableRolesFor('DOCTOR')).toEqual([])
    expect(creatableRolesFor(null)).toEqual([])
  })

  it('asks only for profile fields the role needs', () => {
    expect(createIdFieldsForRole('DOCTOR')).toMatchObject({ specialty: true, licence: true, orgName: false })
    expect(createIdFieldsForRole('PHARMACY_ADMIN')).toMatchObject({ orgName: true, licence: true, cityPincode: true })
    expect(createIdFieldsForRole('LAB_ADMIN')).toMatchObject({ orgName: true, licence: true })
    expect(createIdFieldsForRole('DELIVERY_PARTNER')).toMatchObject({ vehicle: true, licence: false })
    expect(createIdFieldsForRole('PATIENT')).toMatchObject({ cityPincode: true, specialty: false, licence: false })
    expect(createIdFieldsForRole('SUPPORT_AGENT')).toEqual({
      specialty: false, orgName: false, licence: false, cityPincode: false, vehicle: false,
    })
  })
})

describe('role dashboard landing (har role according dashboard)', () => {
  it.each([
    ['PATIENT', '/app'], ['FAMILY_MEMBER', '/app'],
    ['PHARMACY_ADMIN', '/pharmacy/requests'], ['PHARMACIST', '/pharmacy/requests'],
    ['ASHA_WORKER', '/pharmacy/assisted'], ['DOCTOR', '/doctor/appointments'],
    ['LAB_ADMIN', '/lab/orders'], ['LAB_OPERATOR', '/lab/orders'],
    ['DELIVERY_PARTNER', '/delivery'], ['ADMIN', '/admin'],
    ['SUPER_ADMIN', '/admin'], ['SUPPORT_AGENT', '/admin/support'],
  ])('%s opens %s', (role, path) => {
    expect(resolveLanding({ roles: [role], primaryRole: role }).path).toBe(path)
  })
})
