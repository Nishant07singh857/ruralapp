# Security Controls Matrix (SOC 2–style, honest status)

Last updated: 2026-12-12 (180-day Partition D). This is a control
inventory mapped to actual code — **not** a SOC 2 attestation. Status
legend: ✅ implemented in code · 🟡 partial / code-ready, needs operator
or integrator action · ❌ not implemented. Anything 🟡/❌ must not be
represented to auditors, partners or users as done.

## CC6 — Logical access

| Control | Status | Evidence / gap |
|---|---|---|
| Password hashing (bcrypt), OTP hashed at rest | ✅ | `src/lib/auth.ts` (`hashPassword`, `hashOtp`) |
| JWT session, HttpOnly + SameSite=Lax (+Secure in prod), issuer check, fail-fast secret in prod | ✅ | `src/lib/auth.ts` (`signSession`, `verifySession`, `getSecret`) |
| Role-based authorization on admin routes | ✅ | `requireRole` in `src/lib/api.ts`; admin routes under `src/app/api/v1/admin/` |
| Input validation (zod) on API handlers | ✅ | `src/lib/validation/`, per-route schemas |
| Rate limiting on auth/sensitive endpoints | 🟡 | `src/lib/with-rate-limit.ts` + `src/lib/rate-limit.ts` — in-memory (per-instance); multi-instance deploys need Redis-backed limiter (`src/lib/redis.ts` exists) |
| Admin MFA (TOTP RFC 6238, encrypted secret, recovery codes, replay protection) | 🟡 | `src/lib/mfa-totp.ts`, `src/app/api/v1/auth/mfa/**`, UI `src/components/app/admin/security.tsx`. Needs: UserMfa migration, `MFA_ENCRYPTION_KEY` set, admins enrolled, production now defaults MFA-required (fail-closed); `ADMIN_MFA_REQUIRED=false` is only a temporary documented opt-out until admins enroll, integrator stamps `mfaAt` claim at step-up |
| Session revocation (revoke-all) | 🟡 | `src/lib/session-revocation.ts`, `src/app/api/v1/auth/sessions/**`. Needs: `User.tokenVersion` migration + `tv` claim issue/check wiring in `auth.ts`/`api.ts` (exact steps in lib header). Until wired, JWTs remain valid until expiry (7d) |
| Per-device session kill | ❌ | Devices listed/revoked (`UserDevice`), but JWTs are not device-bound yet — revoke-all is the only immediate kill |
| Least-privilege DB roles (app role cannot UPDATE/DELETE AuditLog) | ❌ | Operator task at Postgres provisioning; required for audit-chain value |
| SSO / SCIM for staff | ❌ | Not planned pre-launch; MFA + roles instead |

## CC7 — System operations / change

| Control | Status | Evidence / gap |
|---|---|---|
| CI gates: typecheck, lint, unit tests, no-`user:true` leak guard, build, bundle budget, e2e | ✅ | `.github/workflows/ci.yml` (no continue-on-error) |
| Dependency vulnerability audit in CI | 🟡 | Proposed job in `parts/D/ci-jobs.yml` — integrator to merge (Partition D may not edit CI) |
| Secret scanning in CI (gitleaks) | 🟡 | Proposed in `parts/D/ci-jobs.yml`; also enable GitHub push protection (operator) |
| Accessibility CI (axe) | 🟡 | Proposed snippet only; coordinate with Partition E to avoid duplicate jobs |
| Migrations via `prisma migrate deploy`, no prod `db push` | ✅ | `package.json` scripts guard; `docs/DATABASE.md` |
| Backups + restore runbook | 🟡 | `scripts/db-backup.sh`/`db-restore.sh`, `docs/DATABASE.md`; restore drill on real Postgres still pending (no live proof) |
| Error tracking | 🟡 | `src/lib/sentry.ts` env-gated; needs DSN + alert rules (operator) |
| Structured logging, request IDs | ✅ | `src/lib/logger.ts`, `src/lib/request-id.ts`, `src/lib/with-observability.ts` |
| Uptime/SLO docs | 🟡 | `docs/SLO.md`, `docs/UPTIME.md`; external monitor not yet wired |

## CC8 / integrity — Audit & tamper evidence

| Control | Status | Evidence / gap |
|---|---|---|
| Audit log rows for admin/sensitive actions | ✅ | `AuditLog` model; ~50 `db.auditLog.create` call sites |
| Hash-chained audit log (tamper evidence) | 🟡 | `src/lib/audit-chain.ts` (compute + verify, unit-tested). Needs: `prevHash`/`hash`/`seq` columns, single chained writer with advisory lock, call-site migration, backfill (see `parts/D/notes.md`) |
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
| AI guardrails | ✅ | `src/lib/ai-guard.ts`, `docs/AI_SAFETY.md` |

## Experimentation governance

| Control | Status | Evidence |
|---|---|---|
| Deterministic assignment, % rollout, variants | ✅ | `src/lib/experiments.ts` (consistent hashing) |
| Blocklist: safety gates, Schedule pricing, Rx/consent/auth, payment, licence, dosage | ✅ | `BLOCKED_SURFACE_TERMS`, enforced on create + assignment, unit-tested |
| Kill switch (per-experiment + global env) | ✅ | `killed` flag, `EXPERIMENTS_KILL_SWITCH` |
| Registry persistence + admin UI | 🟡 | Routes/UI done; needs `Experiment` migration |
| Exposure logging (no PHI) | ✅ | `recordExposure` → `DomainEvent` |

## Known gaps before any SOC 2 / enterprise claim

1. No live deployment proof for: Postgres migration drill, backup
   restore, MFA enforcement flip, tokenVersion wiring, audit chaining.
2. No external pen test yet — scope ready in `docs/PENTEST_SCOPE.md`.
3. No WORM audit anchoring, no least-privilege DB roles.
4. Incident response is documented (`docs/INCIDENT_RESPONSE.md`) but
   never exercised; run a tabletop before launch.
5. Vendor/sub-processor register (SMS, payments, hosting, Sentry…)
   not yet maintained — operator task.
