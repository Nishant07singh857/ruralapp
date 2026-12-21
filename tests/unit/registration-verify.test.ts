import { describe, expect, it } from 'vitest'
import {
  evaluateAshaVerifyTransition, evaluateDeliveryVerifyTransition,
  evaluateVerifyTransition, inactiveLoginState, normalizeVehicleType,
} from '@/lib/registration-verify'

describe('registration verify transitions', () => {
  it('pending pharmacy/doctor/lab can be approved or rejected', () => {
    expect(evaluateVerifyTransition('PENDING', 'APPROVED').ok).toBe(true)
    expect(evaluateVerifyTransition('PENDING', 'REJECTED').ok).toBe(true)
  })
  it('already-decided requests cannot flip (live partner stays live)', () => {
    for (const s of ['APPROVED', 'REJECTED']) {
      const r = evaluateVerifyTransition(s, s === 'APPROVED' ? 'REJECTED' : 'APPROVED')
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.status).toBe(409)
    }
  })
  it('missing request is 404, not a 500', () => {
    const r = evaluateVerifyTransition(null, 'APPROVED')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.status).toBe(404)
  })
  it('delivery: only inactive partner with profile is pending', () => {
    expect(evaluateDeliveryVerifyTransition({ role: 'DELIVERY_PARTNER', active: false, hasProfile: true }).ok).toBe(true)
    // arbitrary user id must never be toggled via the delivery kind
    expect(evaluateDeliveryVerifyTransition({ role: 'ADMIN', active: true, hasProfile: false }).ok).toBe(false)
    expect(evaluateDeliveryVerifyTransition({ role: 'PATIENT', active: false, hasProfile: false }).ok).toBe(false)
    const active = evaluateDeliveryVerifyTransition({ role: 'DELIVERY_PARTNER', active: true, hasProfile: true })
    expect(active.ok).toBe(false)
    if (!active.ok) expect(active.status).toBe(409)
    expect(evaluateDeliveryVerifyTransition(null).ok).toBe(false)
  })
  it('asha: only inactive ASHA_WORKER with inactive profile is pending', () => {
    expect(evaluateAshaVerifyTransition(
      { role: 'ASHA_WORKER', active: false, hasProfile: true, profileActive: false }).ok).toBe(true)
    // arbitrary user id must never be toggled via the ASHA kind
    expect(evaluateAshaVerifyTransition(
      { role: 'PATIENT', active: false, hasProfile: false }).ok).toBe(false)
    expect(evaluateAshaVerifyTransition(
      { role: 'ASHA_WORKER', active: false, hasProfile: false }).ok).toBe(false)
    const approved = evaluateAshaVerifyTransition(
      { role: 'ASHA_WORKER', active: true, hasProfile: true, profileActive: true })
    expect(approved.ok).toBe(false)
    if (!approved.ok) expect(approved.status).toBe(409)
    // profile active but login off = already decided, never re-decide
    expect(evaluateAshaVerifyTransition(
      { role: 'ASHA_WORKER', active: false, hasProfile: true, profileActive: true }).ok).toBe(false)
    expect(evaluateAshaVerifyTransition(null).ok).toBe(false)
  })
  it('pending state revealed only after correct password', () => {
    expect(inactiveLoginState(false)).toBeNull()
    expect(inactiveLoginState(true)?.code).toBe('ACCOUNT_PENDING_VERIFICATION')
  })
  it('rejected state: clear ACCOUNT_REJECTED, still hidden on wrong password', () => {
    expect(inactiveLoginState(true, true)?.code).toBe('ACCOUNT_REJECTED')
    expect(inactiveLoginState(true, true)?.message).toContain('rejected')
    // enumeration guard: galat password par rejected bhi nahi dikhta
    expect(inactiveLoginState(false, true)).toBeNull()
    expect(inactiveLoginState(true, false)?.code).toBe('ACCOUNT_PENDING_VERIFICATION')
  })
})

describe('delivery vehicle type normalization (live QA 2026-12-21)', () => {
  it('label-case free text normalizes to the DB enum (was a 500)', () => {
    // Form label literally shows "Bike / Scooter / Bicycle".
    expect(normalizeVehicleType('Bike')).toEqual({ ok: true, vehicleType: 'BIKE' })
    expect(normalizeVehicleType('Bicycle')).toEqual({ ok: true, vehicleType: 'BICYCLE' })
    expect(normalizeVehicleType(' scooter ')).toEqual({ ok: true, vehicleType: 'SCOOTER' })
    expect(normalizeVehicleType('BIKE')).toEqual({ ok: true, vehicleType: 'BIKE' })
  })
  it('common aliases map instead of crashing registration', () => {
    expect(normalizeVehicleType('CYCLE')).toEqual({ ok: true, vehicleType: 'BICYCLE' })
    expect(normalizeVehicleType('cycle')).toEqual({ ok: true, vehicleType: 'BICYCLE' })
    expect(normalizeVehicleType('motorcycle')).toEqual({ ok: true, vehicleType: 'BIKE' })
    expect(normalizeVehicleType('on foot')).toEqual({ ok: true, vehicleType: 'ON_FOOT' })
    expect(normalizeVehicleType('ON-FOOT')).toEqual({ ok: true, vehicleType: 'ON_FOOT' })
  })
  it('empty stays null; unknown is a clean 400 verdict, never a DB 500', () => {
    expect(normalizeVehicleType('')).toEqual({ ok: true, vehicleType: null })
    expect(normalizeVehicleType(undefined)).toEqual({ ok: true, vehicleType: null })
    const bad = normalizeVehicleType('Activa 6G')
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.code).toBe('VEHICLE_TYPE_INVALID')
      expect(bad.message).toContain('Bike')
    }
  })
})
