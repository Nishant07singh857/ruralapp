import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { verifyOtp, signSession, hashPassword } from '@/lib/auth'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { withRateLimit } from '@/lib/with-rate-limit'

export const runtime = 'nodejs'

// POST /api/v1/auth/verify-otp
// Body: { phone?, email?, otp, purpose, name?, password? }
// For 'register': completes registration (creates patient profile if needed)
// For 'login': logs in (issues JWT)
// For 'reset': allows setting a new password
// Rate limit: 5 per minute per IP (OTP brute-force protection).
async function verifyOtpHandler(req: NextRequest) {
  const body = await req.json().catch(() => ({} as any))
  const phone = (body.phone || '').toString().trim()
  const email = (body.email || '').toString().toLowerCase().trim()
  const otp = (body.otp || '').toString().trim()
  const purpose = (body.purpose || 'register').toString()

  if (!otp || (!phone && !email)) return badRequest('otp + (phone or email) required')

  let user = null as any
  if (email) user = await db.user.findUnique({ where: { email } })
  else if (phone) user = await db.user.findUnique({ where: { phone } })

  if (!user) return unauthorized('No pending OTP. Request a new OTP.')

  if (!user.otpExpiry || user.otpExpiry < new Date()) {
    return unauthorized('OTP expired. Request a new one.')
  }
  if (user.otpPurpose !== purpose) {
    return unauthorized(`OTP was issued for ${user.otpPurpose}, not ${purpose}`)
  }

  const valid = await verifyOtp(otp, user.otpHash || '')
  if (!valid) return unauthorized('Invalid OTP')

  // Clear OTP
  await db.user.update({
    where: { id: user.id },
    data: { otpHash: null, otpExpiry: null, otpPurpose: null, isVerified: true },
  })

  if (purpose === 'register') {
    // Update name/password if provided
    const name = (body.name || '').toString().trim() || user.name
    const password = (body.password || '').toString()
    const update: any = { name, isVerified: true }
    if (password && password.length >= 4) {
      update.passwordHash = await hashPassword(password)
    }
    // If user.email ends with @pending.local and they provided real email, update it
    if (user.email.endsWith('@pending.local') && email && !email.endsWith('@pending.local')) {
      update.email = email
    }
    await db.user.update({ where: { id: user.id }, data: update })
    // Create patient profile if not already
    const patient = await db.patient.findUnique({ where: { userId: user.id } })
    if (!patient) {
      await db.patient.create({
        data: {
          userId: user.id,
          city: body.city || null,
          pincode: body.pincode || null,
        },
      })
      await db.familyMember.create({
        data: { patientId: (await db.patient.findUnique({ where: { userId: user.id } }))!.id, name, relationship: 'Self' },
      })
    }
  } else if (purpose === 'reset') {
    const newPassword = (body.newPassword || '').toString()
    if (newPassword.length < 4) return badRequest('newPassword (4+ chars) required')
    const passwordHash = await hashPassword(newPassword)
    await db.user.update({ where: { id: user.id }, data: { passwordHash } })
  }

  // For login + register: issue session token
  if (purpose === 'login' || purpose === 'register') {
    const refreshedUser = await db.user.findUnique({
      where: { id: user.id },
      include: { patient: true, doctor: true, pharmacy: true },
    })
    const session = {
      userId: refreshedUser!.id,
      role: refreshedUser!.role,
      name: refreshedUser!.name,
      email: refreshedUser!.email,
      pharmacyId: refreshedUser!.pharmacy?.id,
      doctorId: refreshedUser!.doctor?.id,
      patientId: refreshedUser!.patient?.id,
    }
    const token = await signSession(session)
    const res = NextResponse.json({ success: true, data: { ok: true, session, user: refreshedUser } })
    withAuthCookie(res, token)

    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: refreshedUser!.role,
        action: purpose === 'login' ? 'OTP_LOGIN' : 'OTP_REGISTER',
        resourceType: 'User',
        resourceId: user.id,
      },
    })

    return res
  }

  return ok({ ok: true, message: 'Password reset successfully. Please log in.' })
}

export const POST = withRateLimit({ limit: 5, windowSec: 60, name: 'verify-otp', message: 'Too many OTP verification attempts. Please wait a minute.' }, verifyOtpHandler)
