/* eslint-disable import/no-anonymous-default-export -- k6 requires a default-exported VU function */
// POST /api/v1/medicine-requests — radius broadcast create: the heaviest
// write path (request + broadcast targets + notifications per pharmacy).
// STAGING ONLY: every iteration creates a real request and notifies real
// (seeded) pharmacies. Keep VUS low (default profile is overridden to a
// gentler ramp unless VUS is set) and clean up seed data afterwards.
import { check, sleep } from 'k6';
import { authParams, jitteredGeo, pick, postJson, profile, SEARCH_TERMS } from './lib/config.js';

export const options = profile(1500);

export default function () {
  const { lat, lng } = jitteredGeo();
  const res = postJson(
    '/medicine-requests',
    {
      medicineName: pick(SEARCH_TERMS),
      quantity: 1,
      radiusKm: 10,
      lat,
      lng,
      // Unique per iteration so idempotency never masks a slow create.
      idempotencyKey: `k6-${__VU}-${__ITER}-${Date.now()}`,
      notes: 'k6 load test (staging seed data)',
    },
    authParams(),
  );
  check(res, {
    'broadcast create 2xx': (r) => r.status >= 200 && r.status < 300,
  });
  sleep(2);
}
