import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/orders/[id]
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const order = await db.order.findUnique({
      where: { id },
      include: {
        items: { include: { medicine: true } },
        patient: { include: { user: true } },
        pharmacy: true,
        payment: true,
        delivery: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    })
    if (!order) return notFound('Order not found')
    return ok({ order })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
