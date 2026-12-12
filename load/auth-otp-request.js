/* eslint-disable import/no-anonymous-default-export -- k6 requires a default-exported VU function */
// POST /api/v1/auth/send-otp — OTP request path.
// WARNING: against a staging with real MSG91 keys this SENDS REAL SMS and
// costs money per iteration. Prefer a staging with ALLOW_DEV_OTP_LOG=true
// and no MSG91 keys (fail-closed 503) or a mocked provider.
// The endpoint is rate-limited (3/min/IP + 60s per-number cooldown), so
// 429 is an EXPECTED, correct response under load — the checks accept it
// and thresholds judge latency + non-429 failures, not raw success rate.
// Numbers are synthetic 9xxxxxxxxx values rotated per iteration.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { postJson, profile } from './lib/config.js';

// 429/503 are correct behaviour here, not failures.
http.setResponseCallback(http.expectedStatuses(200, 429, 503));

export const options = profile(1000, {
  // Most requests SHOULD be rate-limited at any real concurrency.
  checks: ['rate>0.99'],
});

export default function () {
  const suffix = String(100000000 + ((__VU * 100003 + __ITER * 7919) % 899999999));
  const res = postJson('/auth/send-otp', { phone: `9${suffix.slice(0, 9)}`, purpose: 'login' });
  check(res, {
    'otp: 200, 429 (rate-limited) or 503 (SMS not configured)': (r) =>
      [200, 429, 503].includes(r.status),
    'otp: never returns the code': (r) => !/\"otp\"\s*:\s*\"?\d{6}/.test(r.body || ''),
  });
  sleep(1);
}
