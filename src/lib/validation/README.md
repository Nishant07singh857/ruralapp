# API input validation

Every handler that accepts input (JSON body, query string, route params, or
multipart form fields) validates it with zod before use. Schemas live at the
top of each route file, built from the shared primitives in `common.ts`;
parsing goes through `parseBody` / `parseQuery` / `parseParams` /
`validateInput` in `parse.ts`.

## Policy

- **Unknown fields are stripped, not rejected** (zod object default).
  Handlers only see declared fields, so extra keys cannot be smuggled into a
  Prisma `data:` spread. Rejecting unknown keys would break older app
  versions sending legacy fields (this API carries aliases such as
  `cartTotal` / `cartTotalPaise`).
- **Valid input is unchanged.** Schemas accept the shapes existing clients
  send (numeric strings where handlers used `Number(...)`, `'true'`/`'false'`
  query booleans, `+91`-prefixed phones). Only wrong-type / out-of-range
  values are rejected — those previously produced `NaN` behaviour or a 500.
- **Conditional required-ness stays in the handler** (e.g. "lat and lng
  together", "phone or email"), which returns its precise 400. Core auth /
  search / order-create schemas additionally enforce required fields in zod.
- **Malformed JSON is a 400**, not a silent `{}`. An empty body is treated
  as `{}` so action-style POSTs keep working.
- **Webhook** (`payments/webhook`): shape is validated *after* the HMAC
  signature check, with loose objects so unknown Razorpay events/fields pass
  through; wrong types are rejected.
- **No-input handlers** (health, session, list endpoints that read only the
  session, cron cleanup, …) have nothing to validate and are exempt.

## Error shape (HTTP 400)

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request input",
    "issues": [{ "path": "email", "message": "invalid email address" }]
  },
  "code": "VALIDATION_ERROR",
  "issues": [{ "path": "email", "message": "invalid email address" }]
}
```

Compatible with the existing `{ success, error: { code, message } }` envelope
the client reads; `code`/`issues` are mirrored at the top level. Issue
messages never echo submitted values (no password/OTP leakage).
