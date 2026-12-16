// Shared ABDM callback authentication (HIGH 22): shared secret + fresh
// timestamp + single-use nonce claim + optional HMAC signature. The nonce
// is claimed in AuditLog BEFORE any state change, so a replayed callback
// (same nonce) is refused and can never mark a patient VERIFIED or a
// consent GRANTED twice. A unique DB constraint on the nonce hash is the
// schema proposal that closes the remaining concurrent-claim race.
import { db } from '@/lib/db'
import { fail } from '@/lib/api'
import {
  verifyCallbackSecret, verifyCallbackFreshness, verifyCallbackSignature,
} from '@/lib/abdm'

export type CallbackAuth =
  | { ok: true; rawBody: string; nonceHash: string; signatureChecked: boolean }
  | { ok: false; response: ReturnType<typeof fail> }

/**
 * Authenticate + claim. `kind` separates verification vs consent nonces.
 * Call AFTER basic payload validation that does not mutate state, and
 * BEFORE applying the callback; a claimed nonce is burned even if the
 * apply then fails (gateway must retry with a fresh nonce — fail closed).
 */
export async function authenticateAbdmCallback(
  req: Request,
  kind: 'verification' | 'consent',
): Promise<CallbackAuth> {
  const expected = process.env.ABDM_CALLBACK_SECRET
  if (!expected?.trim()) {
    return { ok: false, response: fail({ code: 'CALLBACK_NOT_CONFIGURED', message: 'ABDM callback is not configured' }, 503) }
  }
  if (!verifyCallbackSecret(req.headers.get('x-abdm-callback-secret'), expected)) {
    return { ok: false, response: fail({ code: 'UNAUTHORIZED', message: 'Invalid callback secret' }, 401) }
  }
  const fresh = verifyCallbackFreshness({
    timestamp: req.headers.get('x-abdm-timestamp'),
    nonce: req.headers.get('x-abdm-nonce'),
  })
  if (!fresh.ok) return { ok: false, response: fail({ code: fresh.code, message: fresh.message }, 401) }

  const rawBody = await req.text()
  const sig = verifyCallbackSignature({
    timestamp: fresh.timestamp, nonce: fresh.nonce, rawBody,
    signature: req.headers.get('x-abdm-signature'),
    secret: process.env.ABDM_CALLBACK_SIGNING_SECRET,
  })
  if (!sig.ok) return { ok: false, response: fail({ code: sig.code, message: sig.message }, 401) }

  const resourceId = `${kind}:${fresh.nonceHash}`
  const prior = await db.auditLog.findFirst({
    where: { action: 'ABDM_CALLBACK_NONCE_CLAIMED', resourceType: 'AbdmCallback', resourceId },
    select: { id: true },
  })
  if (prior) {
    return {
      ok: false,
      response: fail(
        { code: 'CALLBACK_REPLAY', message: 'This callback nonce was already used; refusing to apply it again' },
        409,
      ),
    }
  }
  await db.auditLog.create({
    data: {
      actorId: null, actorRole: 'ABDM_GATEWAY',
      action: 'ABDM_CALLBACK_NONCE_CLAIMED',
      resourceType: 'AbdmCallback', resourceId,
      metadata: JSON.stringify({ kind, signatureChecked: sig.signatureChecked }),
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  })
  return { ok: true, rawBody, nonceHash: fresh.nonceHash, signatureChecked: sig.signatureChecked }
}

/** Parse the already-read raw body; null on malformed JSON. */
export function parseCallbackJson(rawBody: string): unknown {
  try { return JSON.parse(rawBody) } catch { return null }
}
