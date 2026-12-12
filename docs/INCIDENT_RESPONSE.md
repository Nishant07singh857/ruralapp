# Incident Response Runbook

Scope: RuralApp platform (patient/pharmacy/doctor/lab/delivery/admin).
Owner: on-call operator (name/phone to fill before launch — a runbook
without a named human is a draft). Review after every incident and at
least quarterly; run one tabletop before first real-patient launch.

## Severity

| Sev | Definition | Examples | Response |
|---|---|---|---|
| S1 | Patient safety, PHI breach, money loss, full outage | Schedule-X dispensed, DB leak, payments double-charging | Immediate; wake owner; consider taking affected flow offline |
| S2 | Partial outage / security event contained | Admin account compromise (contained), pharmacy region down | < 1 hour |
| S3 | Degraded / suspicious, no confirmed harm | Error spike, credential-stuffing attempt, MFA_DISABLED audit row | Same business day |

## First 30 minutes (any S1/S2)

1. **Declare**: note time, reporter, symptoms in an incident log
   (doc/ticket). One incident commander; everyone else takes tasks.
2. **Contain before diagnosing**: use the kill switches below.
3. **Preserve evidence**: do NOT delete logs/rows. Snapshot DB if
   feasible; export `AuditLog` around the window; note chain head hash
   (`verifyChain` in `src/lib/audit-chain.ts`) once chaining is live.
4. **Communicate**: internal status every 30 min. External/user comms
   only via owner; DPDP breach notification duties assessed with
   counsel (DPDP Act timelines) — do not improvise legal statements.

## Kill switches / containment levers (actual mechanisms)

| Lever | How | Effect |
|---|---|---|
| All experiments off | `EXPERIMENTS_KILL_SWITCH=1` + restart | Everyone to control variant |
| One experiment off | Admin → Experiments → Kill switch (PATCH `killed:true`) | Instant control |
| Revoke one user's sessions | `POST /api/v1/auth/sessions/revoke-all` as user, or operator increments `User.tokenVersion` | All their JWTs invalid (once tv wiring live) |
| Force admin MFA | `ADMIN_MFA_REQUIRED=true` + restart | Admin sensitive actions need fresh TOTP |
| Disable a user/pharmacy | `User.active=false` / licence status via admin | Blocks login/operations per existing checks |
| Stop cron/system jobs | Rotate `CRON_SECRET` | System endpoints reject old secret |
| Rotate JWT secret | New `JWT_SECRET` + restart | **All** sessions invalid (nuclear option) |
| Rotate MFA encryption key | Re-encrypt procedure in `parts/D/notes.md` — do NOT just swap env (secrets become unreadable = admin lockout; recovery codes still work) | — |
| Payments pause | Disable Razorpay keys / maintenance flag at gateway | No new captures; reconcile in-flight via `admin/reconciliation` |

## Playbooks

### A. Suspected PHI / DB breach
Contain (revoke DB creds, rotate `JWT_SECRET` + DB password, restrict
network), preserve snapshots, identify scope via AuditLog + access
logs, engage counsel + forensics, DPDP notification assessment,
force password reset + revoke-all for affected users, post-mortem.

### B. Admin account compromise
Revoke-all sessions for the account, disable user, check AuditLog for
actor's actions (licence approvals, settlements, privacy queue,
MFA_DISABLED), revert unauthorized changes, re-enroll MFA, rotate
secrets the account could see. Alert rule to create: any
`MFA_DISABLED` / `SESSIONS_REVOKED_ALL` audit row pages the owner.

### C. Wrong-medicine / Schedule-gate failure (patient safety, S1)
Immediately disable affected pharmacy/medicine listing, identify all
orders in window, contact affected patients/pharmacies via support
with pharmacist guidance, preserve prescription + gate decision
records, root-cause before re-enabling. Never edit order history to
"fix" it — append corrections.

### D. Payment incident (double charge / webhook forgery attempt)
Pause captures, reconcile Razorpay dashboard vs `Payment` rows
(admin reconciliation), refund duplicates via gateway (never manual DB
edits), verify webhook secret rotation, check signature-failure logs.

### E. Dependency / supply-chain vulnerability (critical CVE)
Check reachability, patch or pin, redeploy, rotate secrets if the
vuln class allows exfiltration, note in changelog. CI dependency-audit
job (proposed `parts/D/ci-jobs.yml`) is the early-warning path.

### F. Ransomware / destructive attack
Isolate, do not pay without counsel/owner decision, restore from
backups (`scripts/db-restore.sh`, `docs/DATABASE.md`) into clean
infra, rotate every secret, verify audit chain head against last
WORM anchor before reopening.

## Recovery & post-mortem

- Verify: health endpoint, golden journeys (login, search, order,
  payment test mode), audit chain verification, error rates normal.
- Blameless post-mortem within 5 business days: timeline, root cause,
  what detection missed, action items with owners/dates. Update this
  runbook and `docs/SECURITY_CONTROLS.md` statuses honestly.
- Close only when action items are tracked, not when service is back.
