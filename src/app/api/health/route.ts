import { NextResponse } from 'next/server'
// Liveness probe (senior audit 2026-12-29: no health endpoint).
// Deliberately no DB/vendor detail — just that the process answers.
export const dynamic = 'force-dynamic'
export function GET() {
  return NextResponse.json({ ok: true, service: 'swasth' }, { headers: { 'Cache-Control': 'no-store' } })
}
