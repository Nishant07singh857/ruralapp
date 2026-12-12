/* eslint-disable import/no-anonymous-default-export -- k6 requires a default-exported VU function */
// POST /api/v1/medicines/search — the hottest patient read path
// (medicine match + haversine pharmacy geo + inventory join).
// Public endpoint; no token needed. Seed scale data first
// (scripts/seed-scale.ts) or results are empty and the test is hollow.
import { check, sleep } from 'k6';
import { jitteredGeo, pick, postJson, profile, SEARCH_TERMS } from './lib/config.js';

export const options = profile(800);

export default function () {
  const { lat, lng } = jitteredGeo();
  const res = postJson('/medicines/search', {
    query: pick(SEARCH_TERMS),
    lat,
    lng,
    radiusKm: 15,
  });
  check(res, {
    'search 200': (r) => r.status === 200,
    'search success envelope': (r) => {
      try { return r.json('success') === true; } catch { return false; }
    },
  });
  sleep(1);
}
