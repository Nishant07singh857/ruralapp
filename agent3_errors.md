# Agent 3: Identified Errors and Flaws

Based on the deep analysis from Agent 2, the following errors and flaws have been identified in the codebase:

1. **Complete Authentication Bypass via `x-mock-session` (Critical)**
   - **Location:** `src/lib/api.ts` (in `getSession()` and `getSessionSync()`).
   - **Issue:** The system falls back to a non-verified base64-encoded `x-mock-session` HTTP header if the JWT cookie is absent, allowing trivial forging of administrative sessions.

2. **Hardcoded Password Hash Backdoor (Critical)**
   - **Location:** `src/lib/auth.ts` (in `verifyPassword()`).
   - **Issue:** Hardcoded bypass `if (hash === 'demo') return plain === 'demo'` allows any account with a 'demo' hash to be accessed with the password 'demo'.

3. **Default / Weak JWT Secret (High)**
   - **Location:** `src/lib/auth.ts`
   - **Issue:** Fallback to a publicly known hardcoded string if `process.env.JWT_SECRET` is not set, making it easy to forge JWTs in production if the env var is missing.

4. **Synchronous Session Fetching (High)**
   - **Location:** `src/lib/api.ts`
   - **Issue:** `getSessionSync()` reads exclusively from the vulnerable `x-mock-session` header and must be removed in favor of async JWT verification.

5. **Concurrency & Rate Limiting (Medium)**
   - **Issue:** Failed login attempts are incremented using standard update queries, which can lead to race conditions under high concurrency.

6. **Role Verification Tightening (Low)**
   - **Issue:** Roles are stored as generic strings. Hardcoded string comparisons risk typos and errors; they should be refactored to use constants.
