import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { hashPassword } from '@/lib/auth'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { name, email, password, ownerName, phone, address, pincode } = body

    if (!email || !password || !name) {
      return badRequest('Name, email, and password are required')
    }

    const existingUser = await db.user.findUnique({ where: { email } })
    if (existingUser) return badRequest('Email already registered')

    const hashed = await hashPassword(password)

    // Run in transaction: create User + UserRole + Lab
    const data = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: ownerName || name,
          phone,
          passwordHash: hashed,
          role: 'LAB_ADMIN' // legacy field
        }
      })

      // Enterprise RBAC
      const labRole = await tx.role.upsert({
        where: { code: 'LAB_ADMIN' },
        update: {},
        create: { name: 'Lab Administrator', code: 'LAB_ADMIN' }
      })

      await tx.userRole.create({
        data: { userId: user.id, roleId: labRole.id }
      })

      const lab = await tx.lab.create({
        data: {
          userId: user.id,
          name,
          ownerName: ownerName || user.name,
          address: address || '',
          pincode: pincode || ''
        }
      })

      return { user, lab }
    })

    return ok({ message: 'Lab registered successfully', labId: data.lab.id })

  } catch (error: any) {
    console.error(error)
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 })
  }
}
