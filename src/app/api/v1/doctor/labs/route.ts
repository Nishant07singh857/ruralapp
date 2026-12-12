import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'

export const runtime = 'nodejs'

// GET all labs owned by the doctor
export async function GET(req: NextRequest) {
  try {
    const doctorId = req.headers.get('x-doctor-id')
    if (!doctorId) return unauthorized('Doctor ID required')

    const labs = await db.lab.findMany({
      where: { ownerDoctorId: doctorId }
    })
    
    return ok({ items: labs })
  } catch (error: any) {
    console.error(error)
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 })
  }
}

// POST create a new lab for the doctor
export async function POST(req: NextRequest) {
  try {
    const doctorId = req.headers.get('x-doctor-id')
    const userId = req.headers.get('x-user-id') // Doctor's underlying user
    if (!doctorId || !userId) return unauthorized('Doctor context required')

    const body = await req.json()
    const { name, address, pincode } = body

    if (!name) return badRequest('Lab name is required')

    const doctor = await db.doctor.findUnique({ where: { id: doctorId }, include: { user: true } })

    const lab = await db.lab.create({
      data: {
        ownerDoctorId: doctorId,
        name,
        ownerName: doctor?.user?.name || '',
        address: address || '',
        pincode: pincode || ''
      }
    })

    return ok({ lab })
  } catch (error: any) {
    console.error(error)
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 })
  }
}
