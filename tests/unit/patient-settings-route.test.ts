import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseRoute, VIEW_PATHS } from '@/lib/routes'

// Owner report 2026-12-29: patient Settings page did not open.
// Root cause: VIEW_PATHS had /app/settings but APP_PATTERNS had no
// matching row, so parseRoute returned unknown-protected and the
// shell bounced the patient back home. Every settings view must
// round-trip path -> view.
describe('settings routes open (owner report 2026-12-29)', () => {
  it.each([
    ['/app/settings', 'settings'],
    ['/pharmacy/settings', 'ph-settings'],
    ['/doctor/settings', 'doc-settings'],
    ['/delivery/settings', 'del-settings'],
    ['/lab/settings', 'lab-settings'],
    ['/asha/settings', 'asha-settings'],
    ['/admin/settings', 'admin-settings'],
  ] as const)('%s maps to %s', (path, view) => {
    expect(VIEW_PATHS[view]).toBe(path)
    expect(parseRoute(path)).toMatchObject({ kind: 'app', view })
  })

  it('settings page and patient profile both offer logout', () => {
    const settings = readFileSync('src/components/app/layout/panel-settings.tsx', 'utf8')
    const profile = readFileSync('src/components/app/patient/profile.tsx', 'utf8')
    expect(settings).toContain('performLogout')
    expect(settings).toContain("t('common.logout')")
    expect(profile).toContain('performLogout')
    expect(profile).toContain("view: 'settings'")
  })
})
