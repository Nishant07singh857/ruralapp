import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/pharmacies/[id] — pharmacy detail + inventory summary
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')

  const inventory = await db.inventory.findMany({
    where: { pharmacyId: id },
    include: { medicine: true },
    orderBy: { updatedAt: 'desc' },
  })

  const lowStock = inventory.filter((i) => i.quantity <= 5 && i.availabilityStatus !== 'OUT_OF_STOCK')
  const nearExpiry = inventory.filter((i) => {
    if (!i.expiryDate) return false
    const days = Math.floor((i.expiryDate.getTime() - Date.now()) / 86400000)
    return days < 90
  })

  return ok({
    pharmacy,
    inventory,
    summary: {
      totalSkus: inventory.length,
      inStock: inventory.filter((i) => i.availabilityStatus !== 'OUT_OF_STOCK').length,
      lowStock: lowStock.length,
      nearExpiry: nearExpiry.length,
    },
  })
}
