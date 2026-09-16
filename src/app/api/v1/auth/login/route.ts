import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import type { MockSession } from '@/lib/api'

export const runtime = 'nodejs'

// POST /api/v1/auth/login
// MVP mock: accept any email + "demo" password; bind to the matching user.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({} as any))
  const email = (body.email || '').toString().toLowerCase().trim()
  const password = (body.password || '').toString()
  if (!email) return badRequest('Email required')
  if (password !== 'demo') return unauthorized('Invalid credentials (demo password is "demo")')

  const user = await db.user.findUnique({
    where: { email },
    include: { patient: true, doctor: true, pharmacy: true },
  })
  if (!user) {
    return unauthorized(
      'No user with that email. Try: rahul@example.com, pharmacy@carewell.in, doctor@mehraclinic.in, admin@swasth.in'
    )
  }

  const session: MockSession = {
    userId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    pharmacyId: user.pharmacy?.id,
    doctorId: user.doctor?.id,
    patientId: user.patient?.id,
  }
  return ok({ session, user })
}
