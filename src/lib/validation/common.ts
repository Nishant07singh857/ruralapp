// Shared zod primitives for API input validation (60-day phase, worker C).
//
// Policy (applies to every handler schema built from these):
// - Unknown fields are STRIPPED, not rejected (zod object default). Handlers
//   only ever see fields their schema declares, so a client sending extra
//   keys cannot smuggle them into a Prisma `data:` spread. Rejecting unknown
//   keys instead would break older app versions that send legacy fields
//   (this API already carries legacy aliases, e.g. cartTotal/cartTotalPaise).
// - Valid input is unchanged in meaning: schemas accept the shapes existing
//   clients already send (numbers as numeric strings where handlers used
//   Number(...), booleans as 'true'/'false' in query strings, etc.) and only
//   reject values that are the wrong type / out of range, which previously
//   produced NaN-driven behaviour or a 500.
// - Required-ness that is conditional (e.g. "lat and lng together") stays in
//   the handler, which already returns a precise 400 for it.

import { z } from 'zod'
import { normalizeIndianPhone } from '@/lib/messaging/phone'

/** Opaque row id (cuid in DB, but seed/demo ids vary — only bound the shape). */
export const idSchema = z
  .string()
  .trim()
  .min(1, 'id is required')
  .max(128, 'id is too long')
  .regex(/^[^\s/\\]+$/, 'id is malformed')

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('invalid email address'))

/**
 * Indian mobile, normalised to the 10-digit national form stored in
 * User.phone. Accepts +91/91/0 prefixes and separators, like the OTP flow.
 */
export const phoneSchema = z
  .union([z.string(), z.number()])
  .transform((v, ctx) => {
    const normalized = normalizeIndianPhone(v)
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'invalid Indian mobile number' })
      return z.NEVER
    }
    return normalized.national
  })

export const pincodeSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(z.string().regex(/^[1-9]\d{5}$/, 'invalid pincode'))

/** Integer paise (money unit everywhere; see src/lib/money.ts). >= 0. */
export const paiseSchema = z
  .union([z.number(), z.string().regex(/^-?\d+$/, 'amount must be integer paise')])
  .transform((v) => (typeof v === 'string' ? Number(v) : v))
  .pipe(z.number().int('amount must be integer paise').min(0).max(Number.MAX_SAFE_INTEGER))

/** A finite number, accepting the numeric strings handlers used to Number(). */
export const numericSchema = z
  .union([
    z.number().finite(),
    z.string().trim().regex(/^-?\d+(\.\d+)?$/, 'must be a number'),
  ])
  .transform((v) => (typeof v === 'string' ? Number(v) : v))

export const intSchema = numericSchema.pipe(z.number().int())

export const latitudeSchema = numericSchema.pipe(z.number().min(-90).max(90))
export const longitudeSchema = numericSchema.pipe(z.number().min(-180).max(180))

export const otpSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(z.string().regex(/^\d{4,8}$/, 'invalid OTP'))

/** Login accepts any non-empty password; strength rules live at register. */
export const passwordSchema = z.string().min(1, 'password is required').max(256)

export const shortTextSchema = z.string().trim().max(500)
export const longTextSchema = z.string().max(10_000)

/** Boolean from JSON body or 'true'/'false'/'1'/'0' query string. */
export const booleanSchema = z.union([
  z.boolean(),
  z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1'),
])

/** Query-string integer with bounds (values arrive as strings or null). */
export function queryIntSchema(min: number, max: number) {
  return z
    .string()
    .regex(/^-?\d+$/, 'must be an integer')
    .transform((v) => Number(v))
    .pipe(z.number().int().min(min).max(max))
}

/** page / limit / pageSize as they appear in list endpoints. */
export const paginationQuerySchema = z.object({
  page: queryIntSchema(1, 10_000).optional(),
  limit: queryIntSchema(1, 200).optional(),
  pageSize: queryIntSchema(1, 200).optional(),
})

/**
 * Indian mobile validated but NOT transformed — for handlers that store /
 * compare the value exactly as sent. New code should prefer phoneSchema.
 */
export const phoneStringSchema = z
  .union([z.string(), z.number()])
  .refine((v) => normalizeIndianPhone(v) !== null, 'invalid Indian mobile number')

/**
 * Query-string integer, format-checked only. Bounds/clamping stay in the
 * handler (several list endpoints clamp limit/page instead of rejecting).
 */
export const intStringSchema = z
  .string()
  .regex(/^-?\d+$/, 'must be an integer')
  .transform((v) => Number(v))

/** Array of anything (ids, items, ...) — element shape is handler-checked. */
export const arraySchema = z.array(z.unknown()).max(500)

/**
 * Stored document/avatar URL (final-audit P1): PHI documents must live in
 * signed object storage, never as data: URLs inside Postgres rows.
 * Accepts only an https:// URL (signed storage URL) or this app's own
 * signed-download path (/api/v1/uploads/prescription?... local backend),
 * capped at 2048 chars. Rejects data:/blob:/javascript:/http: and any
 * oversized string, so a 15 MB base64 blob can no longer be persisted.
 */
export const DOCUMENT_URL_MAX_LENGTH = 2048
export function isSafeDocumentUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const v = value.trim()
  if (!v || v.length > DOCUMENT_URL_MAX_LENGTH) return false
  if (/^(data|blob|javascript|file):/i.test(v)) return false
  if (v.startsWith('/api/v1/uploads/')) return !v.includes('..')
  try {
    const url = new URL(v)
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password
  } catch {
    return false
  }
}
export const documentUrlSchema = z
  .string()
  .trim()
  .max(DOCUMENT_URL_MAX_LENGTH, 'document URL is too long — upload the file, do not embed it')
  .refine(isSafeDocumentUrl, 'document URL must be an https signed-storage URL (data: URLs are not accepted)')

/** Any scalar — the fallback for free-form string-ish fields. */
export const scalarSchema = z.union([z.string().max(10_000), z.number().finite(), z.boolean(), z.null()])

/** Free-form JSON object whose contents the handler picks through itself. */
export const recordSchema = z.record(z.string(), z.unknown())

/** Array of free-form objects (order items, inventory rows, ...). */
export const recordArraySchema = z.array(recordSchema).max(500)

/**
 * Body schema for action-style POST/PATCH endpoints that take NO input
 * (logout-adjacent actions, cron ticks, mark-all-read, ...). Unknown
 * fields are stripped (existing clients keep working), an absent body
 * parses as {}, and a malformed-JSON body is a clean 400 instead of
 * being silently ignored (AI KAIN audit item 14).
 */
export const emptyBodySchema = z.object({})
