# Universal login — ek app, sab kuch, role ke according khule

Papa's brief: "universal login" + "jo insan ko app nhi chalne aata hai unke
liye hai" + "ek app me sab kuch" + "role ke according khule".

## What a user experiences

- **One email-OTP login for every role** (mobile-number login was removed
  2026-12-13). No password required (password login stays as a secondary
  path; every password set/change/reset follows the shared policy in
  `src/lib/password-policy.ts` — min 8 chars, letter + number). The same
  identity can hold doctor / pharmacy / lab / delivery / admin roles
  (`User.role` primary + `UserRole` rows).
- **Language selector before login:** the auth/public chrome carries a
  language menu (13 enabled languages, en/hi full, the rest beta with
  Hindi fallback — `LANG_COVERAGE` in `src/lib/i18n.ts`), so a Hindi-first
  user never has to log in in English to change language. First visit
  follows the browser language (Hindi browser → Hindi).
- **Opens directly into the role home**, never a menu:
  patient → mic home `/app`, pharmacy → incoming requests
  `/pharmacy/requests`, ASHA → assisted desk `/pharmacy/assisted`,
  doctor → appointments/consult queue `/doctor/appointments`,
  lab → sample/report queue `/lab/orders`, delivery → assigned deliveries
  `/delivery`, admin → ops dashboard `/admin`, support → `/admin/support`.
  Resolver: `src/lib/role-home.ts` (`resolveLanding`), used by login,
  guard redirects (`homePathForRole`) and the store (`defaultViewForRole`).
- **Multi-role:** last-used role is remembered (localStorage per user +
  server record, so a new device lands the same way) and a one-tap
  switcher in the shell (`UniversalSwitcher`, not topbar) changes role
  without re-login. Role home speaks a short guidance line in the user's
  language (hi/en) once per tab; a speaker button replays it.
- **Family profiles under one login:** switcher lists family members;
  Self opens freely, another member's profile needs an ACTIVE consent
  (`ALL`/`HEALTH_RECORDS`, recorded via `POST /consents`) — re-checked in
  the DB on every switch, revocation stops the next switch.
- **Assisted login:** family/ASHA/pharmacy staff initiates, OTP goes to the
  **patient's own phone**, patient reading it out is the consent. Verify
  issues a 30-minute **scoped** session (order medicine / book appointment
  / view requests only, enforced server-side in `getSession`), with
  `assistedBy` in the claims and audit rows for both sides. It is never a
  full patient session: no role/family/PIN switch, no records export, no
  refresh token. Note: it replaces the assistant's cookie on that device,
  so the assistant logs in again afterwards (by design on pharmacy/ASHA
  devices; a header-token variant is a follow-up if family phones need it).
- **Stays logged in on your own device:** 90-day rotating refresh token
  (httpOnly cookie scoped to `/api/v1/auth`, hash-only storage, reuse of a
  rotated token revokes the family). PIN/biometric quick-unlock was
  removed from the app by owner rule (2026-12-21) — universal login is
  email code / password / Google only; the WebAuthn route that remains is
  the SUPER_ADMIN passkey MFA step-up, not a user unlock. Logout
  denylists that device's access token (`jti`/`sid`) and revokes its
  refresh family, so the session dies immediately; revoke-all
  (tokenVersion) kills every device.
- **ABHA** linking stays optional (existing `/api/v1/abha/*`, masked status
  surfaced in `GET /auth/universal`); ABDM verification/HIU fetch are not
  implemented until NHA onboarding, and the UI says so (verify is disabled
  with the reason while the gateway is unconfigured). **Google** is an
  optional secondary login, env-gated fail-closed
  (`GOOGLE_LOGIN_ENABLED` + `GOOGLE_CLIENT_ID`): verified-email ID token
  (JWKS), only for accounts already OTP-verified, Google `sub` bound on
  first link — no takeover by recycled email, no parallel identity. Until
  those env vars exist the login screen shows a visible "not active yet —
  use the email code" note, not a dead button (and only on the email step,
  never under a sent code). Admin MFA (`ADMIN_MFA_REQUIRED` + step-up gate
  + SUPER_ADMIN passkey route) is unchanged.
- **Zero-learning login screen:** voice guidance in the chosen language
  (speechSynthesis, Listen button), six OTP boxes with paste/autofill
  (`autocomplete="one-time-code"`), inline + spoken errors.

## APIs (all rate-limited, OTP never in any response)

| Route | Purpose |
|---|---|
| `POST /auth/send-otp`, `POST /auth/verify-otp` | existing; verify now issues universal session + refresh cookie + landing |
| `POST /auth/login` | password (secondary); same universal session |
| `GET /auth/universal` | roles, landing, family profiles + consent state, ABHA masked, unlock/Google availability |
| `POST /auth/switch-role` | server-verified role switch, persists last role |
| `POST /auth/family-switch` | consent-checked family profile switch |
| `POST /auth/refresh` | refresh rotation + fresh DB role claims |
| `POST /auth/webauthn` | SUPER_ADMIN passkey ceremonies (MFA step-up), env-gated fail-closed |
| `POST /auth/assisted` | initiate/verify assisted login (OTP SMS to patient's own phone), scoped session |
| `GET/POST /auth/google` | availability + secondary login, env-gated |

## Security notes

- Active-role claim is re-checked against DB roles on **every** request
  (`getSession`); revoking a role or deactivating the user takes effect
  immediately, not at JWT expiry. Client role values are never trusted —
  localStorage last-role is a landing hint only.
- Secrets at rest are hashes only: OTP (bcrypt), refresh token (SHA-256).
  Errors are enumeration-safe (assisted initiate returns the same response
  for unknown numbers; Google/refresh failures are generic).
- Storage without schema change: refresh families, last role, Google sub
  and assisted OTPs are `DomainEvent` rows (latest per aggregate wins,
  same pattern as WebAuthn credentials). **Schema proposal for the DB
  owner:** `RefreshTokenFamily(id, userId, tokenHash, generation,
  expiresAt, revokedAt, usedHashes)`, `User.lastRole`,
  `User.googleSub @unique`, `AssistedLoginGrant(...)` — plus a
  unique/transactional guard so two concurrent refreshes of one token
  cannot both rotate (today the second is caught as reuse on its next use
  and the family is revoked).
- OTP sending is cost-capped (`src/lib/otp-cost-cap.ts`: per-account,
  per-IP and global daily caps) on top of the global API rate limits
  (`src/lib/api-rate-policy.ts`).

## QA checklist

- [ ] Email-OTP login as patient-only → lands `/app` mic home, Hindi voice line.
- [ ] Language selector on the login screen switches to Hindi before login.
- [ ] OTP login as doctor+patient, last role doctor → lands
      `/doctor/appointments`; one-tap switch to patient → `/app`, no re-login.
- [ ] Pharmacy login → `/pharmacy/requests`; lab → `/lab/orders`;
      delivery → `/delivery`; admin → `/admin`; ASHA → `/pharmacy/assisted`.
- [ ] Switch to a role not held (tampered request) → 403, audit row.
- [ ] Revoke a role in DB → next API call with old JWT is rejected.
- [ ] Family: switch to Father without consent → consent-needed message
      (spoken); grant consent → switch works; revoke → next switch blocked.
- [ ] Assisted: ASHA initiates → OTP only on patient phone; wrong OTP x5
      locks; verify → scoped session can order/book/view only; switch-role,
      export, admin all rejected; session dies after 30 min.
- [ ] Refresh: rotate works; replaying the old refresh cookie revokes the
      family and forces OTP login; logout kills refresh on that device.
- [ ] Logout: access token stops working immediately on that device;
      other devices keep their sessions; revoke-all kills every device.
- [ ] Google: env unset → visible "not active yet, use email code" note on
      the email step only (no dead button, nothing under a sent code);
      unknown email → "OTP first"; OTP-verified account links; different
      Google sub same email → refused.
- [ ] Login screen: Listen speaks guidance, OTP autofill/paste works,
      wrong OTP error is inline + spoken.
- [ ] Admin MFA still enforced when `ADMIN_MFA_REQUIRED=true` (step-up).
- [ ] ABHA status masked only; linking optional, login never blocked on it.
