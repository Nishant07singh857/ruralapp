# Launch prep — email OTP, domain, Play Store (papa-side steps marked)

## Email OTP (own OTP, Resend → Brevo → SMTP)
Code ready, fail-closed without keys. Papa-side (no card):
1. resend.com signup (Google) → Domains → Add `nirvyatech.in` → copy DKIM/SPF DNS records shown.
2. brevo.com signup → Settings → Senders & IP → Domains → add `nirvyatech.in` → copy DKIM/SPF/DMARC records shown.
3. Add all records in Cloudflare DNS (below). Wait verified in both.
4. Render env: `RESEND_API_KEY`, `BREVO_API_KEY`, `EMAIL_FROM=Swasth <noreply@nirvyatech.in>`.
5. Test: login page → email OTP → code arrives <1 min. Resend free 3,000/mo (100/day), Brevo free 300/day backup. SMTP fallback does not work on Render free (ports blocked).

## Domain nirvyatech.in (Cloudflare free)
1. cloudflare.com signup → Add site `nirvyatech.in` → Free plan → copy 2 nameservers.
2. At registrar, replace nameservers with Cloudflare's (papa-side, registrar login).
3. Render → swasth → Settings → Custom Domains → add `nirvyatech.in` + `www.nirvyatech.in` → copy CNAME target Render shows.
4. Cloudflare DNS: CNAME `@` and `www` → Render target (proxied ON). Add Resend/Brevo records from above (DNS only for mail records).
5. Render env update: `NEXT_PUBLIC_SITE_URL=https://nirvyatech.in`, `ALLOWED_ORIGINS=https://nirvyatech.in,https://www.nirvyatech.in`. Redeploy, verify HTTPS + health.

## Play Store TWA (Bubblewrap, $25 one-time papa-side)
Prereqs: custom domain live + HTTPS, icons 192/512 + maskable (in public/icons, PNG upload pending), manifest (ready, English default).
1. Play Console account ($25) → create app `Swasth`, package `in.nirvyatech.swasth`.
2. Bubblewrap: `npx @bubblewrap/cli init --manifest https://nirvyatech.in/manifest.webmanifest` → build AAB. Keep keystore + passwords safe (papa).
3. Digital Asset Links: put `/.well-known/assetlinks.json` with SHA-256 fingerprint from Play Console → App signing. Template in docs/assetlinks.template.json — fill fingerprint, move to public/.well-known/.
4. Closed test: 12 testers × 14 days (Play requirement for new personal accounts), then production.
5. Store listing: short/full description (English + Hindi), screenshots (voice mode + normal), privacy policy URL, data-safety form (health data — declare honestly), target API per Play policy at submission time.

## Test accounts (all roles)
`scripts/seed-test-accounts.mjs` — guarded, password from env only:
`SEED_TEST_ACCOUNTS=true TEST_ACCOUNT_PASSWORD='...' node scripts/seed-test-accounts.mjs`
Creates patient/pharmacy/doctor/lab/delivery/admin @nirvyatech.in test IDs (approved test pharmacy/lab/doctor). Delete before real launch.

## Still papa-side / external
Backblaze secret into Render `S3_SECRET_ACCESS_KEY`; Resend+Brevo signup; registrar nameservers; Play $25; grievance officer + legal; elderly-user testing; pen test.
