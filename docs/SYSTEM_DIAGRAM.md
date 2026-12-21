# Swasth — System Diagram

AI KAIN audit item 1. One deployable (Next.js standalone on Render,
single process/port) + managed Postgres + optional Redis + vendor
APIs, all fail-closed when unconfigured. Feature→code mapping:
[FEATURE_MAP.md](FEATURE_MAP.md). Stack rationale:
[ADR-STACK.md](ADR-STACK.md).

```mermaid
flowchart TB
  subgraph clients["Clients"]
    PWA["PWA / web app<br/>patient · pharmacy · doctor · lab<br/>delivery · ASHA · admin"]
    PUB["Public SEO pages<br/>home · medicines · pharmacies · legal"]
  end

  subgraph render["Render web service (1 process, Bun)"]
    NEXT["Next.js 16 standalone<br/>App Router pages + 210 API routes<br/>src/app, src/components/app"]
    LIB["Domain logic<br/>src/lib (money, stock, schedule-gate,<br/>settlement, audit chain, i18n)"]
    SSE["Realtime SSE bus (in-process)<br/>GET /api/v1/realtime/stream"]
    NEXT --> LIB
    NEXT --> SSE
  end

  subgraph data["Data"]
    PG[("PostgreSQL (Neon)<br/>Prisma, 106 models<br/>WS tunnel driver")]
    REDIS[("Redis (optional, Upstash)<br/>cache + rate limits<br/>fail-open cache")]
    STORE[("Private object storage<br/>S3-compatible / Supabase<br/>signed URLs, 300s")]
  end

  subgraph vendors["External vendors (env-gated, fail-closed)"]
    RAZ["Razorpay / RazorpayX<br/>payments + payouts"]
    MSG["MSG91 / Twilio<br/>SMS OTP + WhatsApp"]
    MAIL["Resend → Brevo → SMTP<br/>email chain"]
    FCM["Firebase FCM<br/>web push"]
    AI["Z.ai / AI provider<br/>OCR, matching, forecast"]
    SENTRY["Sentry<br/>error tracking"]
    ABDM["ABDM / ABHA<br/>health-id integration"]
    VIDEO["Daily / Jitsi<br/>doctor consult video"]
  end

  CRON["External cron caller<br/>x-cron-secret"] -->|"/api/v1/system/*"| NEXT
  PWA -->|"HTTPS, session cookie"| NEXT
  PUB --> NEXT
  SSE -->|"EventSource"| PWA
  LIB --> PG
  LIB --> REDIS
  LIB --> STORE
  LIB --> RAZ
  LIB --> MSG
  LIB --> MAIL
  LIB --> FCM
  LIB --> AI
  LIB --> SENTRY
  LIB --> ABDM
  NEXT --> VIDEO
```

## The five boxes, in words

1. **Clients** — one PWA shell, seven role panels (patient, pharmacy,
   doctor, lab, delivery, ASHA, admin) + public SEO pages. Offline:
   service worker (network-first, no API caching), IndexedDB outbox,
   ASHA offline queue.
2. **App server** — a single Next.js standalone process serves pages
   and all API routes; domain rules live in `src/lib`, not in routes.
   Realtime is in-process SSE (the socket.io mini-service was removed
   2026-12-21 — one process/port on Render cannot run it).
3. **Database** — Postgres via Prisma; Neon reached over the
   WebSocket driver because direct TCP 5432 is blocked from Render.
   AuditLog is hash-chained by a Prisma extension; the same extension
   invalidates the pharmacy dashboard cache on stock mutations.
4. **Cache/queue** — optional Redis: pharmacy dashboard cache
   (300s-capped, mutation-invalidated) + rate limiting. No job queue;
   cron endpoints are called by an external scheduler.
5. **Vendors** — payments, SMS/WhatsApp, email, push, AI, Sentry,
   ABDM, consult video. Every integration is env-gated and
   fail-closed: no key = honest error, never a faked success.

## What breaks first (scaling order)

Render free tier (512 MB, sleep) → in-process SSE fan-out (needs
Redis pub/sub for multi-instance) → geo/inventory scans → Neon free
limits. See `docs/SLO.md` and the audit item 63 note.
