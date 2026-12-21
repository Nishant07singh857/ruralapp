// Consult room (10/10 GAPS): appointment-linked doctor-patient consult.
// GET  -> room state (phase, capabilities, consent, chat history, video
//         provider status). Participants only (the appointment's patient
//         or doctor; admins do NOT get chat access — PHI minimisation).
// POST { action: 'consent' }                 patient grants consult consent
// POST { action: 'join' }                    video join (env-gated provider,
//                                            fail-closed; doctor join moves
//                                            CONFIRMED/SCHEDULED -> IN_PROGRESS)
// POST { action: 'message', text }           chat (SupportTicket thread)
// POST { action: 'issue-prescription', items, notes? }  doctor only
// POST { action: 'complete' }                doctor ends consult
// Every action is audit-logged. Chat reuses SupportTicket(category=DOCTOR,
// subject=CONSULT:<appointmentId>) + SupportMessage until a dedicated
// ConsultMessage model lands (docs/CONSULT_ASSISTED.md).
import { NextRequest } from 'next/server'
import { SignJWT } from 'jose'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, forbidden, notFound, requireRole, roleGate } from '@/lib/api'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { relay, channels, events } from '@/lib/realtime'
import { licenceBlockReason } from '@/lib/licence'
import {
  consultCapabilities, consultChatSubject, consultRoomName, consultWindow,
  dailyRoomUrl, hasConsultConsent, jitsiRoomUrl, videoProviderConfig,
} from '@/lib/consult'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const paramsSchema = z.object({ id: idSchema })
const bodySchema = z.object({
  action: z.enum(['consent', 'join', 'message', 'issue-prescription', 'complete']),
  text: z.string().trim().min(1).max(2000).optional(),
  notes: z.string().trim().max(2000).optional(),
  items: z.array(z.object({
    medicineName: z.string().trim().min(1).max(200),
    strength: z.string().trim().max(100).optional(),
    dosage: z.string().trim().max(100).optional(),
    frequency: z.string().trim().max(100).optional(),
    duration: z.string().trim().max(100).optional(),
    quantity: z.number().int().min(1).max(10000).optional(),
    instructions: z.string().trim().max(500).optional(),
  })).min(1).max(50).optional(),
})

type Loaded =
  | { error: Response }
  | { session: NonNullable<Awaited<ReturnType<typeof requireRole>>>; appointment: any; role: 'PATIENT' | 'DOCTOR' }

async function loadParticipant(req: NextRequest, id: string): Promise<Loaded> {
  const gate = await roleGate(req, ['PATIENT', 'DOCTOR'])
  if (!gate.session) return { error: gate.response }
  const session = gate.session
  const appointment = await db.appointment.findUnique({
    where: { id },
    include: {
      patient: { select: { id: true, userId: true, user: { select: { name: true } } } },
      doctor: { select: { id: true, userId: true, specialty: true, verificationStatus: true, licenceNumber: true, licenceExpiryDate: true, user: { select: { name: true } } } },
    },
  })
  if (!appointment) return { error: notFound('Appointment not found') }
  const role = session.role as 'PATIENT' | 'DOCTOR'
  const isParticipant =
    (role === 'PATIENT' && session.patientId === appointment.patientId) ||
    (role === 'DOCTOR' && session.doctorId === appointment.doctorId)
  if (!isParticipant) return { error: forbidden('Not your appointment') }
  return { session, appointment, role }
}

async function chatThread(appointmentId: string, patientUserId: string, create: boolean) {
  const subject = consultChatSubject(appointmentId)
  const existing = await db.supportTicket.findFirst({ where: { subject, category: 'DOCTOR' } })
  if (existing || !create) return existing
  return db.supportTicket.create({
    data: {
      userId: patientUserId, category: 'DOCTOR', subject,
      description: 'Doctor-patient consult chat', status: 'IN_PROGRESS', priority: 'NORMAL',
    },
  })
}

async function audit(session: { userId: string; role: string }, action: string, appointmentId: string, metadata?: object) {
  try {
    await db.auditLog.create({
      data: {
        actorId: session.userId, actorRole: session.role, action,
        resourceType: 'Appointment', resourceId: appointmentId,
        metadata: metadata ? JSON.stringify(metadata) : null,
      },
    })
  } catch { /* best-effort */ }
}

async function consentState(appointment: { patientId: string; doctorId: string }) {
  const rows = await db.consent.findMany({ where: { patientId: appointment.patientId, granteeId: appointment.doctorId } })
  return hasConsultConsent(rows, appointment.doctorId)
}

async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsed = parseParams(await params, paramsSchema)
  if (!parsed.ok) return parsed.response
  const loaded = await loadParticipant(req, parsed.data.id)
  if ('error' in loaded) return loaded.error
  const { appointment, role } = loaded
  const caps = consultCapabilities(appointment, role)
  const thread = await chatThread(appointment.id, appointment.patient.userId, false)
  const messages = thread
    ? await db.supportMessage.findMany({ where: { ticketId: thread.id }, orderBy: { createdAt: 'asc' }, take: 200 })
    : []
  const video = videoProviderConfig()
  const { opensAt, closesAt } = consultWindow(appointment)
  return ok({
    appointment: {
      id: appointment.id, code: appointment.appointmentCode, status: appointment.status,
      type: appointment.type, scheduledAt: appointment.scheduledAt, durationMin: appointment.durationMin,
      doctorName: appointment.doctor.user.name, specialty: appointment.doctor.specialty,
      patientName: appointment.patient.user.name, prescriptionId: appointment.prescriptionId,
    },
    role, phase: caps.phase, opensAt, closesAt,
    canJoinVideo: caps.canJoinVideo, canChat: caps.canChat,
    canIssuePrescription: caps.canIssuePrescription,
    consentGranted: await consentState(appointment),
    video: video.provider === 'none'
      ? { configured: false, provider: null, reason: video.reason }
      : { configured: true, provider: video.provider },
    messages: messages.map((m) => ({
      id: m.id, senderRole: m.senderRole, text: m.content, createdAt: m.createdAt,
      mine: (role === 'PATIENT' && m.senderRole === 'PATIENT') || (role === 'DOCTOR' && m.senderRole === 'DOCTOR'),
    })),
  })
}

async function joinVideo(
  appointment: { id: string; appointmentCode: string },
  role: 'PATIENT' | 'DOCTOR',
  displayName: string,
): Promise<{ url: string; provider: string } | { error: Response }> {
  const cfg = videoProviderConfig()
  if (cfg.provider === 'none') {
    return { error: fail({ code: 'VIDEO_NOT_CONFIGURED', message: 'Video is not available for this consult yet. You can still chat with the doctor here.', details: { reason: cfg.reason } }, 503) }
  }
  const room = consultRoomName(appointment.id)
  if (cfg.provider === 'daily') {
    // Private room + short-lived meeting token, minted server-side only.
    const headers = { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' }
    const exp = Math.floor(Date.now() / 1000) + 2 * 3600
    const createRes = await fetch('https://api.daily.co/v1/rooms', {
      method: 'POST', headers,
      body: JSON.stringify({ name: room, privacy: 'private', properties: { exp, enable_chat: false, eject_at_room_exp: true } }),
    }).catch(() => null)
    if (!createRes || (!createRes.ok && createRes.status !== 409)) {
      return { error: fail({ code: 'VIDEO_PROVIDER_ERROR', message: 'Video could not start. Please use chat, or try again in a minute.' }, 502) }
    }
    const tokenRes = await fetch('https://api.daily.co/v1/meeting-tokens', {
      method: 'POST', headers,
      body: JSON.stringify({ properties: { room_name: room, user_name: displayName, is_owner: role === 'DOCTOR', exp } }),
    }).catch(() => null)
    if (!tokenRes?.ok) {
      return { error: fail({ code: 'VIDEO_PROVIDER_ERROR', message: 'Video could not start. Please use chat, or try again in a minute.' }, 502) }
    }
    const { token } = (await tokenRes.json()) as { token: string }
    return { url: `${dailyRoomUrl(cfg.domain, appointment.id)}?t=${encodeURIComponent(token)}`, provider: 'daily' }
  }
  // Jitsi
  let jwt: string | null = null
  if (cfg.jwtSecret) {
    jwt = await new SignJWT({
      context: { user: { name: displayName, moderator: role === 'DOCTOR' } },
      moderator: role === 'DOCTOR',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('swasth').setAudience('jitsi').setSubject(cfg.domain)
      .setIssuedAt().setExpirationTime('2h')
      .sign(new TextEncoder().encode(cfg.jwtSecret))
  }
  return { url: jitsiRoomUrl(cfg.domain, appointment.id, jwt), provider: 'jitsi' }
}

async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const loaded = await loadParticipant(req, parsedParams.data.id)
  if ('error' in loaded) return loaded.error
  const { session, appointment, role } = loaded
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  const caps = consultCapabilities(appointment, role)

  if (body.action === 'consent') {
    if (role !== 'PATIENT') return forbidden('Only the patient grants consult consent')
    if (await consentState(appointment)) return ok({ consentGranted: true, already: true })
    const { closesAt } = consultWindow(appointment)
    await db.consent.create({
      data: {
        patientId: appointment.patientId, granteeId: appointment.doctorId,
        granteeType: 'DOCTOR', scope: 'CONSULT', status: 'ACTIVE',
        expiresAt: new Date(closesAt.getTime() + 24 * 3600_000),
      },
    })
    await audit(session, 'CONSULT_CONSENT_GRANTED', appointment.id)
    return ok({ consentGranted: true })
  }

  if (body.action === 'message') {
    if (!body.text) return fail({ code: 'BAD_REQUEST', message: 'Message text required' }, 400)
    if (!caps.canChat) return fail({ code: 'CONSULT_CHAT_CLOSED', message: 'Chat for this appointment is closed.' }, 409)
    // Patient consent gates BOTH sides: a doctor may not message a
    // patient who has not granted consult consent (item 17).
    if (!(await consentState(appointment))) {
      return fail({ code: 'CONSENT_REQUIRED', message: role === 'PATIENT' ? 'Please allow the doctor consult first (one tap), then chat.' : 'The patient has not granted consult consent yet.' }, 403)
    }
    const thread = await chatThread(appointment.id, appointment.patient.userId, true)
    const message = await db.supportMessage.create({
      data: { ticketId: thread!.id, senderId: session.userId, senderRole: role, content: body.text },
    })
    const otherUserId = role === 'PATIENT' ? appointment.doctor.userId : appointment.patient.userId
    await relay({ channel: channels.user(otherUserId), event: events.NOTIFICATION, payload: { type: 'CONSULT_MESSAGE', appointmentId: appointment.id } }).catch(() => {})
    await audit(session, 'CONSULT_MESSAGE_SENT', appointment.id, { messageId: message.id })
    return ok({ message: { id: message.id, senderRole: role, text: message.content, createdAt: message.createdAt, mine: true } }, 201)
  }

  if (body.action === 'join') {
    if (!caps.canJoinVideo) {
      return fail({ code: 'CONSULT_NOT_OPEN', message: caps.phase === 'WAITING' ? 'Consult has not started yet. Join opens 10 minutes before your time.' : 'This consult is over.' }, 409)
    }
    if (!(await consentState(appointment))) {
      return fail({ code: 'CONSENT_REQUIRED', message: role === 'PATIENT' ? 'Please allow the doctor consult first (one tap), then join.' : 'The patient has not granted consult consent yet.' }, 403)
    }
    const joined = await joinVideo(appointment, role, session.name || role)
    if ('error' in joined) return joined.error
    if (caps.startsConsult) {
      // Conditional update: only the first doctor-join transitions state.
      await db.appointment.updateMany({
        where: { id: appointment.id, status: { in: ['SCHEDULED', 'CONFIRMED'] } },
        data: { status: 'IN_PROGRESS' },
      })
    }
    await audit(session, 'CONSULT_VIDEO_JOINED', appointment.id, { provider: joined.provider })
    return ok({ videoUrl: joined.url, provider: joined.provider })
  }

  if (body.action === 'issue-prescription') {
    if (!caps.canIssuePrescription) {
      return fail({ code: 'CONSULT_NOT_IN_PROGRESS', message: 'Prescription can be issued only during or after the consult.' }, 409)
    }
    if (!body.items?.length) return fail({ code: 'BAD_REQUEST', message: 'At least one medicine is required' }, 400)
    // Rx basis: patient consult consent + approved/licence-valid doctor.
    // Without both there is no auto-VERIFIED prescription.
    if (!(await consentState(appointment))) {
      return fail({ code: 'CONSENT_REQUIRED', message: 'The patient has not granted consult consent yet.' }, 403)
    }
    const doctorBlock = licenceBlockReason(appointment.doctor, 'Doctor')
    if (doctorBlock) return fail({ code: 'DOCTOR_NOT_VERIFIED', message: doctorBlock }, 403)
    const prescription = await db.prescription.create({
      data: {
        patientId: appointment.patientId, doctorId: appointment.doctorId,
        doctorName: appointment.doctor.user.name, status: 'VERIFIED',
        verificationStatus: 'VERIFIED', verifiedBy: session.userId, verifiedAt: new Date(),
        issuedAt: new Date(), notes: body.notes ?? `Consult ${appointment.appointmentCode}`,
        items: { create: body.items.map((it) => ({ ...it, strength: it.strength ?? null, dosage: it.dosage ?? null, frequency: it.frequency ?? null, duration: it.duration ?? null, quantity: it.quantity ?? null, instructions: it.instructions ?? null })) },
      },
      include: { items: true },
    })
    await db.appointment.update({ where: { id: appointment.id }, data: { prescriptionId: prescription.id } })
    await db.notification.create({
      data: {
        userId: appointment.patient.userId, type: 'PRESCRIPTION_ISSUED',
        title: 'Doctor ne parcha bhej diya / Prescription ready',
        message: `Dr. ${appointment.doctor.user.name} issued your prescription. You can order these medicines now.`,
        data: JSON.stringify({ prescriptionId: prescription.id, appointmentId: appointment.id }),
      },
    })
    await audit(session, 'CONSULT_PRESCRIPTION_ISSUED', appointment.id, { prescriptionId: prescription.id, items: body.items.length })
    return ok({ prescriptionId: prescription.id, items: prescription.items }, 201)
  }

  // complete
  if (role !== 'DOCTOR') return forbidden('Only the doctor can complete the consult')
  if (appointment.status !== 'IN_PROGRESS') {
    return fail({ code: 'CONSULT_NOT_IN_PROGRESS', message: 'Consult is not in progress.' }, 409)
  }
  await db.appointment.update({ where: { id: appointment.id }, data: { status: 'COMPLETED' } })
  await db.notification.create({
    data: {
      userId: appointment.patient.userId, type: 'APPOINTMENT_COMPLETED',
      title: 'Consultation completed',
      message: 'Your consultation is complete. Chat stays open for 24 hours for follow-up questions.',
      data: JSON.stringify({ appointmentId: appointment.id }),
    },
  })
  await audit(session, 'CONSULT_COMPLETED', appointment.id)
  return ok({ status: 'COMPLETED' })
}


// (action enum is exhaustive; complete is the fallthrough above)
export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 60, windowSec: 300, name: 'consult' }, postHandler))

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
