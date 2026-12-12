/* eslint-disable import/no-anonymous-default-export -- k6 requires a default-exported VU function */
// Combined core mix (90-day partition F): one VU loop weighted like real
// patient traffic — search-heavy, some geo listing, some order tracking,
// occasional broadcast create. OTP is deliberately excluded (rate-limited,
// costs SMS money); run auth-otp-request.js separately.
//
// Requires SWASTH_TOKEN_PATIENT (orders + broadcast legs).
import { check, sleep } from 'k6';
import {
  authParams, getJson, jitteredGeo, pick, postJson, profile, SEARCH_TERMS,
} from './lib/config.js';

export const options = profile(1000, {
  'http_req_duration{leg:search}': ['p(95)<800'],
  'http_req_duration{leg:geo}': ['p(95)<600'],
  'http_req_duration{leg:orders}': ['p(95)<700'],
  'http_req_duration{leg:broadcast}': ['p(95)<1500'],
});

export default function () {
  const roll = Math.random();
  const { lat, lng } = jitteredGeo();
  if (roll < 0.5) {
    const res = postJson(
      '/medicines/search',
      { query: pick(SEARCH_TERMS), lat, lng, radiusKm: 15 },
      { headers: { 'Content-Type': 'application/json' }, tags: { leg: 'search' } },
    );
    check(res, { 'search 200': (r) => r.status === 200 });
  } else if (roll < 0.7) {
    const res = getJson(`/pharmacies?lat=${lat}&lng=${lng}&radiusKm=20&verifiedOnly=true`, {
      headers: { 'Content-Type': 'application/json' },
      tags: { leg: 'geo' },
    });
    check(res, { 'geo 200': (r) => r.status === 200 });
  } else if (roll < 0.9) {
    const params = authParams();
    params.tags = { leg: 'orders' };
    const res = getJson('/orders', params);
    check(res, { 'orders 200': (r) => r.status === 200 });
  } else {
    const params = authParams();
    params.tags = { leg: 'broadcast' };
    const res = postJson(
      '/medicine-requests',
      {
        medicineName: pick(SEARCH_TERMS),
        quantity: 1,
        radiusKm: 10,
        lat,
        lng,
        idempotencyKey: `k6-mix-${__VU}-${__ITER}-${Date.now()}`,
        notes: 'k6 load test (staging seed data)',
      },
      params,
    );
    check(res, { 'broadcast 2xx': (r) => r.status >= 200 && r.status < 300 });
  }
  sleep(1);
}
