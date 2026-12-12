import { NextResponse } from "next/server";

// GET /api — service index (final-audit fix: was the create-next-app
// "Hello, world!" stub). Liveness detail lives at /api/v1/health.
export async function GET() {
  return NextResponse.json({
    success: true,
    data: { service: "ruralapp-api", version: "v1", health: "/api/v1/health" },
  });
}
