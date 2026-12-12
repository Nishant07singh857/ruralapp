// Consult room domain logic (10/10 GAPS): appointment-linked doctor-patient
// consult — chat + video provider abstraction + prescription issuance.
// Pure/state-machine parts live here (unit-tested); the route does DB I/O
// reusing Appointment + SupportTicket/SupportMessage (chat) + Consent +
// Prescription + AuditLog. No schema change needed; see
// docs/CONSULT_ASSISTED.md for the eventual dedicated-model proposal.
//
// Video is ENV-GATED and FAIL-CLOSED:
//   CONSULT_VIDEO_PROVIDER=daily  -> needs DAILY_API_KEY + DAILY_DOMAIN;
//     rooms are private and join requires a short-lived meeting token
//     minted server-side (route). Missing keys => video unavailable,
//     chat still works, never a public/guessable room.
//   CONSULT_VIDEO_PROVIDER=jitsi  -> needs CONSULT_JITSI_DOMAIN. With
//     JITSI_JWT_SECRET a signed HS256 token is minted (self-hosted Jitsi
//     with token auth). Without it, only an explicit
//     CONSULT_ALLOW_PUBLIC_JITSI=true opt-in yields a link (public
//     meet.jit.si rooms are unauthenticated — operator must choose that).
//   unset/none                    -> chat-only, honest VIDEO_NOT_CONFIGURED.

export type ConsultPhase = 'WAITING' | 'OPEN' | 'ENDED' | 'CANCELLED'

export interface ConsultAppointmentLike {
  status: string
  scheduledAt: Date | string
  durationMin: number
  type: string
}

/** Join window: opens 10 min early, closes 15 min after scheduled end. */
export const CONSULT_EARLY_JOIN_MIN = 10
export const CONSULT_LATE_JOIN_MIN = 15
/** Chat stays available this long after completion (follow-up questions). */
export const CONSULT_CHAT_FOLLOWUP_HOURS = 24

export function consultWindow(a: ConsultAppointmentLike): { opensAt: Date; closesAt: Date } {
  const start = new Date(a.scheduledAt).getTime()
  const end = start + Math.max(5, a.durationMin || 30) * 60_000
  return {
    opensAt: new Date(start - CONSULT_EARLY_JOIN_MIN * 60_000),
    closesAt: new Date(end + CONSULT_LATE_JOIN_MIN * 60_000),
  }
}

export function consultPhase(a: ConsultAppointmentLike, now: Date = new Date()): ConsultPhase {
  if (a.status === 'CANCELLED' || a.status === 'NO_SHOW') return 'CANCELLED'
  if (a.status === 'COMPLETED') return 'ENDED'
  const { opensAt, closesAt } = consultWindow(a)
  if (now.getTime() < opensAt.getTime()) return 'WAITING'
  if (now.getTime() > closesAt.getTime()) return 'ENDED'
  return 'OPEN'
}

/** Who may do what, given phase + role. Doctor joining starts the consult. */
export function consultCapabilities(
  a: ConsultAppointmentLike,
  role: 'PATIENT' | 'DOCTOR',
  now: Date = new Date(),
): { phase: ConsultPhase; canJoinVideo: boolean; canChat: boolean; canIssuePrescription: boolean; startsConsult: boolean } {
  const phase = consultPhase(a, now)
  const { closesAt } = consultWindow(a)
  const chatFollowup =
    a.status === 'COMPLETED' &&
    now.getTime() <= closesAt.getTime() + CONSULT_CHAT_FOLLOWUP_HOURS * 3_600_000
  return {
    phase,
    canJoinVideo: phase === 'OPEN' && a.type !== 'CHAT' && a.type !== 'IN_PERSON',
    canChat: phase === 'WAITING' || phase === 'OPEN' || chatFollowup,
    // Prescription only once the consult actually happened (IN_PROGRESS or
    // just-completed) — never for a merely scheduled appointment.
    canIssuePrescription: role === 'DOCTOR' && (a.status === 'IN_PROGRESS' || a.status === 'COMPLETED'),
    startsConsult: role === 'DOCTOR' && phase === 'OPEN' && a.status !== 'IN_PROGRESS',
  }
}

/** Consent scopes that authorize a consult with this doctor. */
export const CONSULT_CONSENT_SCOPES = ['CONSULT', 'HEALTH_RECORDS', 'ALL'] as const

export interface ConsentLike {
  granteeId: string
  granteeType: string
  scope: string
  status: string
  expiresAt: Date | string | null
  revokedAt: Date | string | null
}

export function hasConsultConsent(
  rows: ConsentLike[],
  doctorId: string,
  now: Date = new Date(),
): boolean {
  return rows.some(
    (r) =>
      r.granteeType === 'DOCTOR' &&
      r.granteeId === doctorId &&
      (CONSULT_CONSENT_SCOPES as readonly string[]).includes(r.scope) &&
      r.status === 'ACTIVE' &&
      !r.revokedAt &&
      (!r.expiresAt || new Date(r.expiresAt).getTime() > now.getTime()),
  )
}

// ---------- Video provider abstraction ----------

export type VideoProviderConfig =
  | { provider: 'daily'; apiKey: string; domain: string }
  | { provider: 'jitsi'; domain: string; jwtSecret: string | null; allowPublic: boolean }
  | { provider: 'none'; reason: string }

export function videoProviderConfig(
  env: Record<string, string | undefined> = process.env,
): VideoProviderConfig {
  const provider = (env.CONSULT_VIDEO_PROVIDER || '').trim().toLowerCase()
  if (provider === 'daily') {
    const apiKey = env.DAILY_API_KEY?.trim()
    const domain = env.DAILY_DOMAIN?.trim().replace(/^https?:\/\//, '').replace(/\/$/, '')
    if (!apiKey || !domain || !/^[a-z0-9-]+\.daily\.co$/i.test(domain)) {
      return { provider: 'none', reason: 'DAILY_API_KEY / DAILY_DOMAIN not configured' }
    }
    return { provider: 'daily', apiKey, domain }
  }
  if (provider === 'jitsi') {
    const domain = env.CONSULT_JITSI_DOMAIN?.trim().replace(/^https?:\/\//, '').replace(/\/$/, '')
    if (!domain || !/^[a-z0-9.-]+$/i.test(domain)) {
      return { provider: 'none', reason: 'CONSULT_JITSI_DOMAIN not configured' }
    }
    const jwtSecret = env.JITSI_JWT_SECRET?.trim() || null
    const allowPublic = env.CONSULT_ALLOW_PUBLIC_JITSI === 'true'
    if (!jwtSecret && !allowPublic) {
      return {
        provider: 'none',
        reason: 'Jitsi needs JITSI_JWT_SECRET (token auth) or explicit CONSULT_ALLOW_PUBLIC_JITSI=true',
      }
    }
    return { provider: 'jitsi', domain, jwtSecret, allowPublic }
  }
  return { provider: 'none', reason: 'CONSULT_VIDEO_PROVIDER not set (chat-only)' }
}

/** Unguessable room name: appointment cuid is unguessable; code is not used. */
export function consultRoomName(appointmentId: string): string {
  return `swasth-${appointmentId.replace(/[^a-zA-Z0-9]/g, '')}`
}

export function dailyRoomUrl(domain: string, appointmentId: string): string {
  return `https://${domain}/${consultRoomName(appointmentId)}`
}

export function jitsiRoomUrl(domain: string, appointmentId: string, jwt?: string | null): string {
  const base = `https://${domain}/${consultRoomName(appointmentId)}`
  return jwt ? `${base}?jwt=${encodeURIComponent(jwt)}` : base
}

/** Chat thread identity inside SupportTicket (category DOCTOR). */
export function consultChatSubject(appointmentId: string): string {
  return `CONSULT:${appointmentId}`
}
