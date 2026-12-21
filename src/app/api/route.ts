import { NextResponse } from "next/server";
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// GET /api — service index (final-audit fix: was the create-next-app
// "Hello, world!" stub). Liveness detail lives at /api/v1/health.
async function GETHandler() {
  return NextResponse.json({
    success: true,
    data: { service: "ruralapp-api", version: "v1", health: "/api/v1/health" },
  });
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
