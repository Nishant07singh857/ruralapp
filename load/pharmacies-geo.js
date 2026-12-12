/* eslint-disable import/no-anonymous-default-export -- k6 requires a default-exported VU function */
// GET /api/v1/pharmacies?lat&lng&radiusKm — geo pharmacy listing
// (parameterised haversine raw SQL). Public endpoint.
import { check, sleep } from 'k6';
import { getJson, jitteredGeo, profile } from './lib/config.js';

export const options = profile(600);

export default function () {
  const { lat, lng } = jitteredGeo(10);
  const res = getJson(`/pharmacies?lat=${lat}&lng=${lng}&radiusKm=20&verifiedOnly=true`);
  check(res, {
    'pharmacies 200': (r) => r.status === 200,
    'pharmacies success envelope': (r) => {
      try { return r.json('success') === true; } catch { return false; }
    },
  });
  sleep(1);
}
