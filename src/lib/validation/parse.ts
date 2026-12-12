// Parse helpers + the one consistent validation-error shape.
//
// Error shape (HTTP 400), compatible with the existing { success, error }
// envelope the client already reads (src/lib/api-client.ts), with `code` and
// `issues` also mirrored at the top level:
//   {
//     success: false,
//     error: { code: 'VALIDATION_ERROR', message: 'Invalid request input',
//              issues: [{ path: 'email', message: 'invalid email address' }] },
//     code: 'VALIDATION_ERROR',
//     issues: [ ...same... ]
//   }
// Issue messages never echo the submitted value (no password/OTP leakage).

import { NextResponse } from 'next/server'
import { z } from 'zod'

export interface ValidationIssue {
  path: string
  message: string
}

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse }

export function issuesOf(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.') || '(root)',
    message: issue.message,
  }))
}

export function validationErrorResponse(error: z.ZodError): NextResponse {
  const issues = issuesOf(error)
  return NextResponse.json(
    {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request input', issues },
      code: 'VALIDATION_ERROR',
      issues,
    },
    { status: 400 },
  )
}

function badJsonResponse(): NextResponse {
  const issues = [{ path: '(body)', message: 'request body must be valid JSON' }]
  return NextResponse.json(
    {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request input', issues },
      code: 'VALIDATION_ERROR',
      issues,
    },
    { status: 400 },
  )
}

/** Validate an already-parsed value (webhook payload, form fields, tests). */
export function validateInput<T>(schema: z.ZodType<T>, value: unknown): ParseResult<T> {
  const result = schema.safeParse(value)
  if (!result.success) return { ok: false, response: validationErrorResponse(result.error) }
  return { ok: true, data: result.data }
}

/**
 * Read + validate a JSON request body.
 * An empty body is treated as {} so action-style POSTs with all-optional
 * fields keep working; a non-empty malformed body is a 400 (previously it
 * silently became {} and failed later with a misleading "field required").
 * A JSON array/scalar body is validated as-is — object schemas reject it.
 */
export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<ParseResult<T>> {
  const text = await req.text().catch(() => '')
  if (!text.trim()) return validateInput(schema, {})
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, response: badJsonResponse() }
  }
  return validateInput(schema, json)
}

/**
 * Validate query params. Only keys the schema declares are read (unknown
 * query params are ignored, matching the strip-unknown-fields policy);
 * repeated params keep the first value, like URLSearchParams.get().
 */
export function parseQuery<T>(req: Request, schema: z.ZodType<T>): ParseResult<T> {
  const params = new URL(req.url).searchParams
  const raw: Record<string, string> = {}
  // z.object schemas expose their shape; fall back to all params otherwise.
  const shape = (schema as { shape?: Record<string, unknown> }).shape
  const keys = shape ? Object.keys(shape) : [...params.keys()]
  for (const key of keys) {
    const value = params.get(key)
    if (value !== null) raw[key] = value
  }
  return validateInput(schema, raw)
}

/** Validate Next.js route params ({ id } etc.) after awaiting them. */
export function parseParams<T>(params: Record<string, string | string[]>, schema: z.ZodType<T>): ParseResult<T> {
  return validateInput(schema, params)
}
