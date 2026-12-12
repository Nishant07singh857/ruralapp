# Cost model — per-order infra + vendor cost

90-day partition F. Implementation: `src/lib/unit-economics.ts` (pure,
unit-tested), `GET /api/v1/admin/unit-economics?days=30` (real aggregates),
admin Analytics → "Unit economics" card.

## Honesty rules

- **Every unit cost below is an ASSUMPTION**, not a vendor quote. Replace
  each with the invoiced rate via its `COST_*` env var as soon as a vendor
  contract/invoice exists; the admin card names which values are env
  overrides vs defaults.
- Revenue per order = platform fee + delivery fee actually recorded on
  orders (not GMV). GMV is shown for context only.
- Counts the platform does not instrument yet are **excluded and named**,
  never estimated (see "Not yet instrumented").
- Zero orders in the window ⇒ per-order figures are `null` / an honest
  empty state, never ₹0/order.

## Per-order cost table (defaults = assumptions)

Money is paise (100 paise = ₹1) everywhere.

| Line | Kind | Default (assumption) | Env override | Basis in code |
|---|---|---|---|---|
| Payment gateway (Razorpay) | variable | 2.36% of online-paid (2% + GST), ₹0 fixed | `COST_RAZORPAY_BPS`, `COST_RAZORPAY_FIXED_PAISE` | successful non-COD `Payment.amount` |
| OTP SMS (MSG91) | variable | ₹0.25 / OTP | `COST_SMS_PER_OTP_PAISE` | send count — **not instrumented yet, excluded** |
| WhatsApp utility | variable | ₹0.80 / message | `COST_WHATSAPP_PER_MSG_PAISE` | send count — **not instrumented yet, excluded** |
| AI calls (OCR/match/voice/forecast) | variable | ₹1.50 / call | `COST_AI_PER_CALL_PAISE` | call count — **not instrumented yet, excluded** |
| Maps / geocoding | variable | ₹0.50 / call | `COST_MAPS_PER_CALL_PAISE` | no Maps vendor wired (haversine in-app) — count genuinely 0 |
| Hosting (app) | fixed | ₹4,000 / month | `COST_HOSTING_MONTHLY_PAISE` | allocated × windowDays/30 |
| Database + Redis | fixed | ₹2,500 / month | `COST_DB_MONTHLY_PAISE` | allocated × windowDays/30 |
| Sentry | fixed | ₹2,600 / month | `COST_SENTRY_MONTHLY_PAISE` | allocated × windowDays/30 |
| Storage + CDN + backups | fixed | ₹1,000 / month | `COST_STORAGE_CDN_MONTHLY_PAISE` | allocated × windowDays/30 |

Fixed total at defaults: **₹10,100/month**. COD orders pay no gateway fee;
that is modelled (only non-COD successful payments enter the gateway line).

## Worked example (illustrative, from the unit test fixture)

100 orders, ₹50,000 GMV, platform+delivery fees ₹5,500, half paid online:
gateway ₹590 + SMS/WhatsApp/AI ₹170 (if instrumented) + fixed ₹10,100
⇒ cost/order ≈ ₹108.60 vs revenue/order ₹55 ⇒ contribution ≈ **−₹53.60/order**
at 100 orders/month. Break-even at that variable contribution
(₹47.70/order before fixed) is **212 orders/month**. The point of the card
is to watch this number move with real volume, not to trust the example.

## Not yet instrumented (excluded lines)

`otp_sent`, `whatsapp_sent`, `ai_call` DomainEvents do not exist yet, so
the API passes those counts as 0 **and** lists them in `excludedLines`;
the card displays the exclusion. To include them: emit the event at each
send/call site (`src/lib/messaging.ts`, AI routes) and count them in
`src/app/api/v1/admin/unit-economics/route.ts` like the funnel counts in
admin stats. Until then, true per-order cost is **higher** than shown by
roughly (OTP + WhatsApp + AI) per order.

## Capacity limits — what breaks first

Documented from the current architecture; verify with `load/` k6 runs on
staging at seed scale (see `load/README.md`). No load numbers are claimed
here until those runs happen.

1. **Broadcast fan-out (write path).** One medicine request creates a
   broadcast target + notification (+ WhatsApp rail) per nearby verified
   pharmacy. Cost and latency grow linearly with pharmacy density in the
   radius. Mitigations already in place: radius cap (50 km), anonymized
   payloads. Next: cap targets per request, batch notification inserts.
2. **Haversine geo scans.** Pharmacy geo + medicine search compute
   distance in SQL over approved pharmacies (lat/lng index exists, no
   PostGIS). Fine at hundreds–thousands of pharmacies; at tens of
   thousands, add PostGIS `geography` + GiST index or a bounding-box
   prefilter before the haversine.
3. **OTP rate limits.** 3/min/IP + 60 s per-number cooldown: a hard
   ceiling on login throughput per IP (shared NAT in villages will hit
   this first). Monitor 429 rate before raising.
4. **Single Postgres, no read replica.** All reads/writes (orders,
   broadcast, analytics aggregates, wallet ledger) share one database.
   Admin stats/unit-economics aggregates scan the window each call —
   cache or pre-aggregate when order volume makes them slow (React Query
   staleTime 30 s already dedupes admin-side).
5. **Realtime relay.** Socket fan-out for order/request events is a
   single service; horizontal scaling needs the Redis adapter verified
   under load.
6. **Fixed-cost floor.** At default assumptions, ~212 orders/month at
   ₹55 revenue/order just covers fixed infra — below that, every order
   loses money before support/delivery-partner costs (not in this model).
   Delivery partner payout and support cost per order must be added when
   the payout ledger exists; they are **not** in the table above.

## Updating assumptions

Set the `COST_*` env vars in the deployment environment (documented for
`.env.example` in the partition parts file; coordinator merges). The API
response's `assumptionSource` field states which values came from env.
