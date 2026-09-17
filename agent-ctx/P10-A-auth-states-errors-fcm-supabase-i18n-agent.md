# P10-A — Auth states + Error pages + Multilingual expansion + FCM push + Supabase file upload for prescriptions

## File inventory

### NEW (8 files)
- `src/components/app/auth/forgot-password.tsx` — `ForgotPasswordScreen`
- `src/components/app/auth/reset-password.tsx` — `ResetPasswordScreen`
- `src/components/app/common/error-pages.tsx` — `ErrorPage`, `ErrorPageScreen`, `ErrorBoundary`, `useOfflineFor`
- `src/components/app/common/file-upload.tsx` — `FileUpload` component (drag-drop, preview, progress)
- `src/components/app/notifications/fcm-provider.tsx` — `FcmProvider` (FCM web push setup)
- `src/app/api/v1/uploads/prescription/route.ts` — POST, multipart upload (Supabase with local fallback)
- `src/app/api/v1/devices/register-token/route.ts` — POST, saves FCM token on User row
- `public/firebase-messaging-sw.js` — service worker for FCM background notifications

### MODIFIED (8 files)
- `src/store/app-store.ts` — added `AuthView` type + `authView` state + `setAuthView` action; expanded `Lang` to `'en' | 'hi' | 'mr' | 'bn' | 'ta'`
- `src/lib/i18n.ts` — added 3 new language dicts (mr, bn, ta) + ~90 new keys for auth/fcm/upload/error/lang namespaces (EN + HI translations for all new keys); reordered dicts declaration after the dicts are defined
- `src/components/app/app-shell.tsx` — wrapped in ErrorBoundary; added FcmProvider; added OfflineGate; routes auth views by authView when session is null
- `src/components/app/login.tsx` — added "Forgot password?" link that calls setAuthView('forgot')
- `src/components/app/layout/topbar.tsx` — language dropdown (5 langs with check); bell shows amber dot when notifications not granted; opens enable-notifications dialog
- `src/lib/api-client.ts` — added session-expired interceptor (clears session + toasts on 401 UNAUTHORIZED)
- `src/components/app/patient/prescriptions.tsx` — replaced text URL input with `<FileUpload>` component
- `src/components/app/patient/prescription-ocr.tsx` — extract() flow persists file to Supabase first via uploads/prescription endpoint before sending to OCR; save() uses persisted URL

## Design notes

### File upload fallback strategy
The `/api/v1/uploads/prescription` route tries Supabase Storage first. If Supabase fails (bucket not created, RLS blocks, env missing, network), it gracefully writes to `public/uploads/{bucket}/{userId}/{filename}` so the file is still accessible via a relative URL. The `backend` field in the response tells the client which backend was used. Audit log records `backend: 'supabase' | 'local' | 'none'` in metadata.

### FCM lifecycle
1. `FcmProvider` mounts with the user session.
2. It does NOT auto-request permission — user must explicitly opt in via the topbar bell (which shows an amber dot when permission is not granted).
3. User clicks bell → "Enable notifications" dialog → "Enable now" button → `Notification.requestPermission()` → if granted, gets FCM token via `getToken()` with VAPID key + SW registration → POST `/devices/register-token` → success toast.
4. After grant, `FcmProvider` (on next mount/refresh) sets up `onMessage()` listener for foreground messages → toast + window event.
5. Background messages are handled by `firebase-messaging-sw.js`.

### Auth view routing
`AppShell` now routes by `authView` (login/forgot/reset/pharmacy-register) when session is null. `setSession(s)` resets `authView` to `'login'` so we don't get stuck in forgot/reset after a successful login.

### Error boundary
`<ErrorBoundary>` wraps the entire app. Any uncaught render error → `ErrorPage type="500"` with a "Try again" button that resets the boundary state. `OfflineGate` detects offline-for-≥5s and shows `ErrorPage type="offline"`.

### Multilingual
Marathi, Bengali, Tamil dicts include ~110 core keys each (app/common/login/role/nav/home/med/order/cart/rx/auth/fcm/upload/error/lang). Other keys fall back to English via `dicts[lang]?.[key] ?? dicts.en[key] ?? key`. Topbar language dropdown shows all 5 with a check next to the active one.

## Bugs encountered & fixed
1. Initially put `const dicts = { en, hi, mr, bn, ta }` BEFORE the `mr`/`bn`/`ta` consts. TS caught it ("Block-scoped variable used before its declaration"). Moved `dicts` to after all dict consts.
2. Initially had a duplicate bell icon in the topbar (one for enable prompt + one invisible for the notifications popover). Consolidated into a single bell that decides what to do on click based on `notifGranted`.

## Verification
- `bun run lint` → 0 errors / 0 warnings
- `bunx tsc --noEmit` → 0 errors in any P10-A file (11 pre-existing errors in non-P10-A files only)
- Dev server: `GET /` → 200
- `POST /api/v1/auth/forgot-password` → 200 with `{ resetToken, resetUrl }`
- `POST /api/v1/auth/reset-password { token, newPassword: 'demo' }` → 200 with auto-login session
- `POST /api/v1/auth/login` (after reset) → 200 (password actually changed)
- `POST /api/v1/uploads/prescription` (with cookie, PNG and PDF) → 200 with `backend: 'local'` (Supabase buckets not created in dashboard, graceful fallback works)
- `POST /api/v1/devices/register-token` → 200 with `{ ok: true, registered: true }`
- `GET /firebase-messaging-sw.js` → 200 (Content-Type: application/javascript)
- Audit log: `PRESCRIPTION_FILE_UPLOAD` row created with metadata
- All 5 languages selectable via topbar dropdown

