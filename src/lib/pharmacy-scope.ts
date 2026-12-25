// Resolve the pharmacy a PHARMACY_ADMIN/PHARMACIST session operates.
// Ownership is verified against the DB (owner row or PharmacyMember);
// a pharmacyId in the JWT alone is never trusted for money/customer
// data. Returns null when the user belongs to no pharmacy.

import { db } from '@/lib/db'
import type { MockSession } from '@/lib/api'

export async function resolveOwnPharmacyId(session: MockSession): Promise<string | null> {
  let pharmacyId = session.pharmacyId ?? null
  if (!pharmacyId) {
    const owned = await db.pharmacy.findUnique({
      where: { userId: session.userId },
      select: { id: true },
    })
    pharmacyId = owned?.id ?? null
  }
  if (!pharmacyId) {
    const member = await db.pharmacyMember.findFirst({
      where: { userId: session.userId },
      select: { pharmacyId: true },
    })
    pharmacyId = member?.pharmacyId ?? null
  }
  if (!pharmacyId) return null
  const [owned, member] = await Promise.all([
    db.pharmacy.findFirst({
      where: { id: pharmacyId, userId: session.userId },
      select: { id: true },
    }),
    db.pharmacyMember.findFirst({
      where: { pharmacyId, userId: session.userId },
      select: { id: true },
    }),
  ])
  return owned || member ? pharmacyId : null
}
