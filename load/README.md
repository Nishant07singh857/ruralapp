# Load tests (k6) — core APIs

90-day partition F. **Staging only.** The broadcast scenario creates real
medicine requests and notifies pharmacies; the OTP scenario sends real SMS
if the target has MSG91 keys. Never point `BASE_URL` at production.

## Status

**First real run: 2026-12-21** (audit item 61), k6 v0.54.0 against the
local standalone server + throwaway Postgres (full repo schema, A/B seed,
no scale seed — search results empty). The run immediately found a real
bug: `load/lib/config.js` used `new URL(...)`, which does not exist in
k6's JS runtime, so every script threw before starting. Fixed with a
regex host parse.

| Scenario | Profile | Reqs | p95 | Failed | Checks | Verdict |
|---|---|---|---|---|---|---|
| medicines-search (cold, 1st run) | 5 VU, 20s hold | 28 | 388 ms | 1/28 | 54/56 | cold-start outlier |
| orders-list | 3 VU, 10s hold | 63 | 289 ms | 0 | 126/126 | thresholds PASS (exit 0) |
| medicines-search (warm) | 3 VU, 10s hold | 72 | 188 ms | 0 | 144/144 | p95 PASS; p99 threshold crossed by one 12.8s outlier |

Caveats, honestly: the host was under heavy parallel load (load average
14–37 on a shared 1.5-CPU box), data was drill-size (no `seed-scale`), and
only 2 of 6 scenarios ran (broadcast/OTP create rows/send SMS — staging
only). These numbers prove the scripts run and the endpoints hold up at
smoke load; they are **not** capacity numbers. Re-run all six on staging
with scale seed before quoting p95/p99 anywhere.

## Prerequisites

1. Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/
2. A staging deployment with migrations applied.
3. Seed scale data so search/geo/broadcast have something to hit:

   ```bash
   # dry-run first (prints the plan, writes nothing)
   bun scripts/seed-scale.ts --pharmacies=500 --medicines=2000 --orders=5000
   # apply (refuses production; requires the explicit opt-in)
   ALLOW_SEED_SCALE=true bun scripts/seed-scale.ts --apply \
     --pharmacies=500 --medicines=2000 --orders=5000
   ```

4. A seeded patient login on staging; copy its `swasth-token` cookie value
   into `SWASTH_TOKEN_PATIENT` (needed for orders + broadcast legs).

## Run

```bash
export BASE_URL=https://staging.example.com   # your staging origin
export SWASTH_TOKEN_PATIENT='<swasth-token cookie value>'

k6 run load/medicines-search.js
k6 run load/pharmacies-geo.js
k6 run load/orders-list.js
VUS=5 k6 run load/medicine-request-broadcast.js   # write path: keep VUS low
k6 run load/auth-otp-request.js                   # see SMS warning in file
k6 run load/all-core.js                           # weighted mix
```

Tune with `VUS` / `DURATION` env (defaults: ramp to 20 VUs, hold 2m).
Geo centre defaults to Lucknow; override with `LOAD_LAT` / `LOAD_LNG` to
match where seed data was placed.

## Thresholds (pass/fail gate)

Each script fails the run (exit code 99) if breached:

| Scenario | p95 | Notes |
|---|---|---|
| medicines search | < 800 ms | hottest read: match + geo + inventory |
| pharmacies geo | < 600 ms | haversine raw SQL |
| orders list | < 700 ms | role-scoped list |
| broadcast create | < 1500 ms | heaviest write: targets + notifications |
| OTP request | < 1000 ms | 429/503 are correct, not failures |
| all-core mix | < 1000 ms overall, per-leg as above | |

Plus `http_req_failed < 1%` and `checks > 99%` everywhere. These are
starting budgets for a single small staging instance, not SLOs — tighten
or relax from the first real staging numbers, and see
`docs/COST_MODEL.md` § Capacity limits for what breaks first as volume
grows (broadcast fan-out, haversine scans without a geo index, OTP rate
limits).

## Cleanup

Seed rows are prefixed `SEED-SCALE` / `seed-scale+…@example.invalid` /
order codes `SEEDSCALE-…`. Delete them from staging after the run (or
reset the staging DB) so analytics/funnel numbers stay honest.

> Guard: non-local `BASE_URL` is refused unless `ALLOW_LOAD_TEST_TARGET=true` (staging only); production-looking hosts are always refused.
