import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import * as bcrypt from 'bcryptjs'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, [ROLES.DOCTOR])
    if (!session || !session.doctorId) return badRequest('Authentication required')

    // Read from legacy ownedPharmacies, but also could read from DoctorClinic
    const doctor = await db.doctor.findUnique({
      where: { id: session.doctorId },
      include: { ownedPharmacies: { include: { user: true } } }
    })

    return ok({ clinics: doctor?.ownedPharmacies || [] })
  } catch (err: any) {
    console.error('API ERROR GET /api/v1/doctor/clinic:', err)
    return badRequest(err.message || 'Internal Server Error')
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole(req, [ROLES.DOCTOR])
    if (!session || !session.doctorId) return badRequest('Authentication required')

    const body = await req.json().catch(() => ({} as any))
    if (!body.name || !body.email || !body.password) return badRequest('Name, email, and password required')
    
    body.email = body.email.toString().toLowerCase().trim()

    const existingUser = await db.user.findUnique({ where: { email: body.email } })
    if (existingUser) return badRequest('Email is already registered')

    const passwordHash = await bcrypt.hash(body.password, 10)

    // 1. Create the Pharmacy Admin User
    const user = await db.user.create({
      data: {
        email: body.email,
        name: body.name + ' Admin',
        role: ROLES.PHARMACY_ADMIN,
        passwordHash,
        active: true,
        isVerified: true
      }
    })

    // Enterprise Auth Sync
    const dbRole = await db.role.upsert({
      where: { name: ROLES.PHARMACY_ADMIN },
      update: {},
      create: { name: ROLES.PHARMACY_ADMIN }
    })
    await db.userRole.create({ data: { userId: user.id, roleId: dbRole.id } })

    // 2. Create the Pharmacy (Legacy link for backward compat)
    const pharmacy = await db.pharmacy.create({
      data: {
        userId: user.id,
        ownerDoctorId: session.doctorId,
        name: body.name,
        address: 'Clinic Address',
        verificationStatus: 'APPROVED'
      }
    })

    // Enterprise Pharmacy Member
    await db.pharmacyMember.create({
      data: { pharmacyId: pharmacy.id, userId: user.id, role: 'OWNER' }
    })

    // 3. Enterprise Clinic & DoctorClinic Link
    const clinic = await db.clinic.create({
      data: {
        name: body.name,
        verificationStatus: 'APPROVED'
      }
    })
    await db.doctorClinic.create({
      data: {
        doctorId: session.doctorId,
        clinicId: clinic.id,
        relationshipType: 'OWNER'
      }
    })

    const updatedDoc = await db.doctor.findUnique({
      where: { id: session.doctorId },
      include: { ownedPharmacies: { include: { user: true } } }
    })

    // Audit Log
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'CLINIC_CREATED',
        resourceType: 'Clinic',
        resourceId: clinic.id,
        ipAddress: req.headers.get('x-forwarded-for') || ''
      }
    })

    return ok({ clinics: updatedDoc?.ownedPharmacies || [] })
  } catch (err: any) {
    console.error('API ERROR POST /api/v1/doctor/clinic:', err)
    return badRequest(err.message || 'Internal Server Error')
  }
}
