import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Owner rule 2026-12-23: voice is patient section ONLY (public
// patient-facing + patient panel) — never pharmacy/doctor/lab/
// delivery/ASHA/admin. Live-panel audit 2026-12-24 found the floating
// VoiceOperator mic on every work panel; these pins keep it out.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('voice scope: patient section only', () => {
  it('VoiceOperator self-hides for every non-patient role', () => {
    const voice = read('src/components/app/common/voice-operator.tsx')
    expect(voice).toContain(
      "const isNonPatientRole = !session || (session.role !== 'PATIENT' && session.role !== 'FAMILY_MEMBER')",
    )
    expect(voice).toContain('isNonPatientRole || isChatOpen || isAuthScreenEarly) return null')
  })

  it('app shell only mounts the voice chunk for patient/family sessions', () => {
    const shell = read('src/components/app/app-shell.tsx')
    expect(shell).toContain(
      'if (role !== ROLES.PATIENT && role !== ROLES.FAMILY_MEMBER) return null',
    )
  })

  it('topbar voice-nav mic stays patient/family only', () => {
    const topbar = read('src/components/app/layout/topbar.tsx')
    expect(topbar).toContain(
      '{(session.role === ROLES.PATIENT || session.role === ROLES.FAMILY_MEMBER) && (\n          <VoiceNavButton surface="patient"',
    )
  })

  it('ASHA panel has no voice search mic', () => {
    const asha = read('src/components/app/asha/home.tsx')
    expect(asha).not.toContain('listenOnce')
    expect(asha).not.toContain('voiceSearch')
    expect(asha).not.toMatch(/\bMic\b/)
  })

  it('admin verify queue has no voice toggle', () => {
    const verify = read('src/components/app/admin/verify-queue.tsx')
    expect(verify).not.toContain('TopToggles')
  })

  it('no work panel renders a mic or voice button', () => {
    for (const dir of ['pharmacy', 'doctor', 'lab', 'delivery', 'admin', 'asha']) {
      const views = read(`src/components/app/${dir}/views.tsx`)
      expect(views, dir).not.toContain('VoiceNavButton')
      expect(views, dir).not.toContain('VoiceOperator')
    }
  })
})

describe('panel shell routing', () => {
  it('topbar user menu never sends work roles into patient views', () => {
    const topbar = read('src/components/app/layout/topbar.tsx')
    // Old code: profile -> 'home', support -> 'support' for work roles,
    // both /app* paths that bounce off the role guard.
    expect(topbar).not.toContain("? 'asha-home' : 'home'")
    expect(topbar).toContain("'ph-dashboard'")
    expect(topbar).toContain("'admin-dashboard'")
  })
})

describe('live panel audit fixes', () => {
  it('zero states reframe instead of leading with 0', () => {
    expect(read('src/components/app/doctor/appointments.tsx')).toContain('pro3.doc.appt.queueClear')
    expect(read('src/components/app/pharmacy/requests.tsx')).toContain('pro3.pharm.requestsClear')
    expect(read('src/components/app/admin/dashboard.tsx')).toContain('admin4.dashboard.verdictSubClear')
  })

  it('list toolbar never shows a meaningless 0 / 0 count', () => {
    const tools = read('src/components/app/common/list-tools.tsx')
    expect(tools).toContain('{p.total > 0 ? (')
    expect(tools).not.toContain('{p.count} / {p.total}</span>')
  })

  it('segmented count badge stays inline with its label', () => {
    const seg = read('src/components/design/segmented.tsx')
    expect(seg).toContain('flex-row items-center justify-center gap-1.5')
    expect(seg).not.toContain('flex-col items-center justify-center gap-0.5')
  })

  it('AI forecast 402 renders an honest upgrade state, not a retry loop', () => {
    const forecast = read('src/components/app/pharmacy/forecast.tsx')
    expect(forecast).toContain("e?.status === 402 || e?.code === 'PLAN_UPGRADE_REQUIRED'")
    expect(forecast).toContain("setView('ph-subscription')")
    const friendly = read('src/lib/friendly-error.ts')
    expect(friendly).toContain("status === 402 || code === 'PLAN_UPGRADE_REQUIRED') return 'plan-upgrade'")
  })

  it('bottom nav footprint token clears sticky CTAs and toasts', () => {
    expect(read('src/app/globals-app.css')).toContain('--sw-bottom-nav-h: 5.5rem')
    expect(read('src/components/app/toaster-lazy.tsx')).toContain('var(--sw-bottom-nav-h, 5.5rem) + 1rem')
  })
})
