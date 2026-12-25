# Security Controls Matrix (SOC 2–style, honest status)

Last updated: 2026-12-23 (P2 docs refresh against current code). This is a control
inventory mapped to actual code — **not** a SOC 2 attestation. Status
legend: ✅ implemented in code · 🟡 partial / code-ready, needs operator
or integrator action · ❌ not implemented. Anything 🟡/❌ must not be
represented to auditors, partners or users as done.

## CC6 — Logical access

| Control | Status | Evidence / gap |
|---|---|---|
| Password hashing (bcrypt), OTP hashed at rest | ✅ | `src/lib/auth.ts` (`hashPassword`, `hashOtp`) |
| Password policy on every set/change/reset path | ✅ | `src/lib/password-policy.ts` — min 8 chars, letter + number, shared `validateNewPassword`; login of older passwords is not gated |
| JWT session, HttpOnly + SameSite=Lax (+Secure in prod), issuer check, fail-fast secret in prod | ✅ | `src/lib/auth.ts` (`signSession`, `verifySession`, `getSecret`) |
| Role-based authorization on admin routes | ✅ | `requireRole` in `src/lib/api.ts`; admin routes under `src/app/api/v1/admin/` |
| Input validation (zod) on API handlers | ✅ | `src/lib/validation/`, per-route schemas |
| Rate limiting (global + per-route) | ✅ | `src/lib/api-rate-policy.ts` via `src/proxy.ts`: per-IP/min ceilings for mutations (120), general GET (300) and public catalogue GET (120), env-tunable; stricter per-route `withRateLimit` on auth/OTP/AI. Counters in Redis when `REDIS_URL` is set, else in-process (single-instance only); `RATE_LIMIT_REQUIRE_REDIS=1` fails closed in a fleet |
| OTP/SMS daily cost caps | ✅ | `src/lib/otp-cost-cap.ts` — per-account (10/day), per-IP (50/day) and global SMS caps, env-tunable, fail-closed when exceeded |
| Admin MFA (TOTP RFC 6238, encrypted secret, recovery codes, replay protection) | 🟡 | Code complete: `UserMfa` model, `src/lib/mfa-totp.ts`, `src/app/api/v1/auth/mfa/**`, UI `src/components/app/admin/security.tsx`, `mfaAt` step-up claim enforced by `src/lib/admin-mfa-gate.ts`; production defaults MFA-required (fail-closed), `ADMIN_MFA_REQUIRED=false` is a temporary documented opt-out. Operator still must set `MFA_ENCRYPTION_KEY` and enrol admins |
| Session revocation (revoke-all + logout) | ✅ | `User.tokenVersion` + `tv` claim checked per request (`src/lib/api.ts`); logout denylists the access token's `jti`/`sid` and revokes that device's refresh family (`src/lib/session-revocation.ts`, `src/app/api/v1/auth/logout/route.ts`), so the 7-day JWT dies immediately on logout; legacy tokens without `jti`/`sid` fall back to a tokenVersion bump |
| Per-device session kill | 🟡 | Devices listed/revoked (`UserDevice`, `src/app/api/v1/auth/sessions/**`); logout kills that device's access + refresh session without touching other devices. Access JWTs are session-bound (`sid`), not hardware-bound |
| Least-privilege DB roles (app role cannot UPDATE/DELETE AuditLog) | ❌ | Operator task at Postgres provisioning; required for audit-chain value |
| SSO / SCIM for staff | ❌ | Not planned pre-launch; MFA + roles instead |

## CC7 — System operations / change

| Control | Status | Evidence / gap |
|---|---|---|
| CI gates: typecheck, lint, unit tests, no-`user:true` leak guard, build, bundle budget, e2e | ✅ | `.github/workflows/ci.yml` (no continue-on-error) |
| Dependency vulnerability audit in CI | ✅ | `dependency-audit` job in `.github/workflows/ci.yml` (`bun audit`, no continue-on-error) |
| Secret scanning in CI (gitleaks) | 🟡 | `gitleaks-action` job in `.github/workflows/ci.yml` ✅; GitHub push protection is still an operator toggle |
| Accessibility CI (axe) | ✅ | `a11y-axe` job in `.github/workflows/ci.yml` (axe-core on public pages + login, WCAG 2.2 AA) |
| Migrations via `prisma migrate deploy`, no prod `db push` | ✅ | `package.json` scripts guard; `docs/DATABASE.md` |
| Backups + restore runbook | 🟡 | `scripts/db-backup.sh`/`db-restore.sh`, `docs/DATABASE.md`; restore drill on real Postgres still pending (no live proof) |
| Error tracking | 🟡 | `src/lib/sentry.ts` env-gated; needs DSN + alert rules (operator) |
| Structured logging, request IDs, log redaction | ✅ | `src/lib/logger.ts` (`redactForLog` strips secret/PHI-shaped keys recursively), `src/lib/request-id.ts`, `src/lib/with-observability.ts` |
| Uptime/SLO docs | 🟡 | `docs/SLO.md`, `docs/UPTIME.md`; external monitor not yet wired |

## CC8 / integrity — Audit & tamper evidence

| Control | Status | Evidence / gap |
|---|---|---|
| Audit log rows for admin/sensitive actions | ✅ | `AuditLog` model; ~50 `db.auditLog.create` call sites |
| Hash-chained audit log (tamper evidence) | 🟡 | `seq`/`prevHash`/`hash` columns landed; chained writer in `src/lib/db.ts` + `src/lib/audit-chain.ts` (compute + verify, unit-tested). Honest limits: on chain-write error it falls back to a plain insert, and there is no WORM anchor or least-privilege DB role yet, so this is tamper-evidence, not tamper-proofing |
| WORM anchoring of chain head (object-lock export) | ❌ | Design in notes.md; needs operator bucket with Object Lock + daily export job |
| Payment webhook signature verification (timing-safe) | ✅ | `src/lib/payments/razorpay.ts` |
| Cron/system endpoints secret-gated | ✅ | `CRON_SECRET` checks, e.g. `src/app/api/v1/system/cleanup/route.ts` |

## CC6/CC9 — Data protection & privacy (DPDP)

| Control | Status | Evidence / gap |
|---|---|---|
| Consent capture + DPDP export/erasure/grievance | ✅ | `src/lib/consent.ts`, `src/lib/data-rights.ts`, `docs/DPDP.md` |
| Analytics without PHI (allowlisted metadata) | ✅ | `src/lib/analytics.ts` privacy contract |
| Security headers (CSP, HSTS, X-Frame-Options DENY, …) | ✅ | `next.config.ts` |
| Encryption in transit (TLS) | 🟡 | Assumed at reverse proxy/host; verify on real deployment, HSTS already sent |
| Encryption at rest (DB/disk) | 🟡 | Depends on Postgres host; operator must confirm + document |
| MFA secret encryption at rest (AES-256-GCM) | 🟡 | Code ✅ (`src/lib/mfa-totp.ts`), key management is operator's: generate, store in secret manager, rotation plan in notes.md |
| Schedule H/H1/X drug gate (fail-closed) | ✅ | `src/lib/schedule-gate.ts` + tests; experiments blocklisted from this surface (`src/lib/experiments.ts`) |
| Upload malware/active-content scan | 🟡 | `src/lib/upload-scan.ts`: built-in PDF active-content (JavaScript/launch/embedded-file) rejection always on; external scanner hook (`MALWARE_SCAN_URL`) env-gated, infected/error/timeout rejects the upload, `MALWARE_SCAN_REQUIRE=1` fails closed when unconfigured. Operator must provision a scanner (bytes may contain PHI — signed DPA) |
| AI guardrails | ✅ | `src/lib/ai-guard.ts`, `docs/AI_SAFETY.md` |

## Experimentation governance

| Control | Status | Evidence |
|---|---|---|
| Deterministic assignment, % rollout, variants | ✅ | `src/lib/experiments.ts` (consistent hashing) |
| Blocklist: safety gates, Schedule pricing, Rx/consent/auth, payment, licence, dosage | ✅ | `BLOCKED_SURFACE_TERMS`, enforced on create + assignment, unit-tested |
| Kill switch (per-experiment + global env) | ✅ | `killed` flag, `EXPERIMENTS_KILL_SWITCH` |
| Registry persistence + admin UI | ✅ | `Experiment` model in `prisma/schema.prisma`; routes/UI done |
| Exposure logging (no PHI) | ✅ | `recordExposure` → `DomainEvent` |

## Known gaps before any SOC 2 / enterprise claim

1. No live deployment proof for: Postgres migration drill, backup
   restore, MFA enrolment/enforcement flip on the real deployment,
   external malware scanner, Redis-backed rate limiting in a fleet.
2. No external pen test yet — scope ready in `docs/PENTEST_SCOPE.md`.
3. No WORM audit anchoring, no least-privilege DB roles.
4. Incident response is documented (`docs/INCIDENT_RESPONSE.md`) but
   never exercised; run a tabletop before launch.
5. Vendor/sub-processor register (SMS, payments, hosting, Sentry…)
   not yet maintained — operator task.
