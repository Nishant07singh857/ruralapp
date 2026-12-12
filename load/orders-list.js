/* eslint-disable import/no-anonymous-default-export -- k6 requires a default-exported VU function */
// GET /api/v1/orders — role-scoped order list (patient token).
// Requires SWASTH_TOKEN_PATIENT for a seeded staging patient with orders.
import { check, sleep } from 'k6';
import { authParams, getJson, profile } from './lib/config.js';

export const options = profile(700);

export default function () {
  const res = getJson('/orders', authParams());
  check(res, {
    'orders 200': (r) => r.status === 200,
    'orders has items array': (r) => {
      try { return Array.isArray(r.json('data.items')); } catch { return false; }
    },
  });
  sleep(1);
}
