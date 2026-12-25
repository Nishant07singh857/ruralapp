// Admin panel switches (owner 2026-12-25): admin can disable the
// whole ASHA panel in one click from Settings. Off = ASHA entry/API
// blocked gracefully, data preserved, re-enable restores everything.
// Raw SQL so the switch works even before `prisma generate` reruns
// for the PlatformSetting model (migration creates the table).
import { db } from '@/lib/db'

export const ASHA_PANEL_KEY = 'panel.asha.enabled'

export async function isAshaPanelEnabled(): Promise<boolean> {
  try {
    const rows = await db.$queryRaw<{ value: string }[]>`
      SELECT "value" FROM "PlatformSetting" WHERE "key" = ${ASHA_PANEL_KEY} LIMIT 1`
    return rows[0]?.value !== 'false'
  } catch {
    // Table not migrated yet / DB hiccup: panel stays on (fail-open for
    // availability; admin toggle takes effect once migration runs).
    return true
  }
}

export async function setAshaPanelEnabled(enabled: boolean, updatedBy: string): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "PlatformSetting" ("key", "value", "updatedBy", "updatedAt")
    VALUES (${ASHA_PANEL_KEY}, ${String(enabled)}, ${updatedBy}, NOW())
    ON CONFLICT ("key") DO UPDATE
      SET "value" = EXCLUDED."value", "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = NOW()`
}
